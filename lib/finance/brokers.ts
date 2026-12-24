/**
 * Broker / business account.
 *
 * The business name lives on `organizations`; this row adds the finance
 * profile and is the parent of every contact, truck, shipment and payment.
 * `brokers.id` equals the organisation id, so RLS and organisation membership
 * cover the finance tables without a second tenant concept.
 */

import { withUserContext, type SqlClient } from "@/lib/db/connection";
import type { AppContext } from "@/lib/auth/context";
import { mapBroker } from "./map";
import { brokerInputSchema } from "./schemas";
import type { Broker } from "./types";
import { NotFoundError, UserFacingError } from "@/lib/services/errors";
import { assertCanManageCompany } from "./access";

const BROKER_SELECT = `
  select b.*, o.name as business_name
  from brokers b
  join organizations o on o.id = b.id
  where b.id = $1
`;

export interface BrokerInput {
  ownerName: string;
  phone: string;
  email?: string | null;
  preferredLanguage?: "en" | "hi" | "gu";
}

/** Create or update the finance profile for the signed-in business. */
export async function registerBroker(ctx: AppContext, input: BrokerInput): Promise<Broker> {
  assertCanManageCompany(ctx);
  const parsed = brokerInputSchema.parse(input);
  return withUserContext(ctx.userId, async (sql) => {
    await sql.query(
      `insert into brokers (id, owner_name, phone, email, preferred_language)
       values ($1, $2, $3, $4, $5)
       on conflict (id) do update set
         owner_name = excluded.owner_name,
         phone = excluded.phone,
         email = excluded.email,
         preferred_language = excluded.preferred_language`,
      [ctx.orgId, parsed.ownerName, parsed.phone, parsed.email || null, parsed.preferredLanguage ?? "en"],
    );
    await audit(sql, ctx, "broker.registered", "broker", ctx.orgId, {
      ownerName: parsed.ownerName,
    });
    return readBroker(sql, ctx);
  });
}

export async function getBroker(ctx: AppContext): Promise<Broker> {
  return withUserContext(ctx.userId, (sql) => readBroker(sql, ctx));
}

async function readBroker(sql: SqlClient, ctx: AppContext): Promise<Broker> {
  const result = await sql.query(`${BROKER_SELECT}`, [ctx.orgId]);
  if (result.rows.length === 0) {
    throw new UserFacingError(
      "Business setup is not complete. Save the business profile before adding contacts or shipments.",
    );
  }
  return mapBroker(result.rows[0]);
}

/** Used by other finance services: fail with a clear message, not a foreign key error. */
export async function requireBrokerRow(sql: SqlClient, brokerId: string): Promise<void> {
  const result = await sql.query(`select 1 from brokers where id = $1`, [brokerId]);
  if (result.rows.length === 0) {
    throw new UserFacingError(
      "Business setup is not complete. Save the business profile first.",
    );
  }
}

/**
 * Create the finance profile row on demand, so a new company can add a dealer,
 * a truck owner, a truck or a shipment before it saves the profile. The
 * business name comes from the organisation; the owner name and phone stay
 * blank until the profile screen saves them.
 */
export async function ensureBrokerRow(sql: SqlClient, ctx: AppContext): Promise<void> {
  await sql.query(
    `insert into brokers (id, owner_name, phone)
     select o.id, coalesce(btrim(o.name), ''), coalesce(btrim(o.contact_phone), '')
     from organizations o where o.id = $1
     on conflict (id) do nothing`,
    [ctx.orgId],
  );
}

export async function audit(
  sql: SqlClient,
  ctx: AppContext,
  action: string,
  entity: string,
  entityId: string | null,
  details: Record<string, unknown>,
): Promise<void> {
  await sql.query(
    `insert into audit_logs (org_id, user_id, action, entity, entity_id, details)
     values ($1, $2, $3, $4, $5, $6::jsonb)`,
    [ctx.orgId, ctx.userId, action, entity, entityId, JSON.stringify(details)],
  );
}

export function notFound(entity: string): never {
  throw new NotFoundError(entity);
}
