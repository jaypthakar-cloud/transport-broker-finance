/**
 * Contacts: dealers, truck owners, or both.
 *
 * One contact row per person/business. `roles` is an array, so a truck owner
 * who also buys goods is the same contact on both sides. Search covers name,
 * phone and company name.
 */

import { withUserContext, type SqlClient, type Row } from "@/lib/db/connection";
import type { AppContext } from "@/lib/auth/context";
import { mapContact } from "./map";
import { contactInputSchema, contactRoleSchema, contactUpdateSchema } from "./schemas";
import type { Contact, ContactRole } from "./types";
import { clampPage, pageOf, PAGE_LIMITS, type Page, type PageParams } from "./pagination";
import { audit, ensureBrokerRow } from "./brokers";
import { NotFoundError, UserFacingError } from "@/lib/services/errors";
import { assertCanWrite } from "./access";

const CONTACT_SELECT = `
  select c.*,
         (select count(*)::int from shipments s
          where s.broker_id = c.broker_id
            and (s.dealer_contact_id = c.id or s.truck_owner_contact_id = c.id)) as shipment_count
  from contacts c
`;

export interface ContactInput {
  name: string;
  phone: string;
  companyName?: string | null;
  address?: string | null;
  roles: ContactRole[];
  notes?: string | null;
}

export interface ContactWithCounts extends Contact {
  shipmentCount: number;
}

export async function createContact(ctx: AppContext, input: ContactInput): Promise<Contact> {
  assertCanWrite(ctx);
  const parsed = contactInputSchema.parse(input);
  return withUserContext(ctx.userId, async (sql) => {
    await ensureBrokerRow(sql, ctx);

    // The same phone number is the same person. Reuse that row and add the new
    // role instead of making a second contact with the same name and number.
    const existing = await sql.query(
      `select id from contacts
       where broker_id = $1 and app.normalize_phone($2) <> ''
         and app.normalize_phone(phone) = app.normalize_phone($2)
       limit 1`,
      [ctx.orgId, parsed.phone],
    );
    if (existing.rows.length > 0) {
      const contactId = String(existing.rows[0].id);
      for (const role of parsed.roles) {
        await ensureContactRole(sql, ctx, contactId, role);
      }
      const reused = await sql.query(
        `update contacts set
           company_name = coalesce(company_name, $3),
           address = coalesce(address, $4)
         where broker_id = $1 and id = $2
         returning *`,
        [ctx.orgId, contactId, parsed.companyName ?? null, parsed.address ?? null],
      );
      const contact = mapContact(reused.rows[0]);
      await audit(sql, ctx, "contact.reused", "contact", contactId, {
        name: contact.name,
        roles: contact.roles,
      });
      return contact;
    }

    const result = await sql.query(
      `insert into contacts (broker_id, name, phone, company_name, address, roles, notes)
       values ($1, $2, $3, $4, $5, $6::contact_role[], $7)
       returning *`,
      [
        ctx.orgId,
        parsed.name,
        parsed.phone,
        parsed.companyName ?? null,
        parsed.address ?? null,
        toPgArray(parsed.roles),
        parsed.notes ?? null,
      ],
    );
    const contact = mapContact(result.rows[0]);
    await audit(sql, ctx, "contact.created", "contact", contact.id, {
      name: contact.name,
      roles: contact.roles,
    });
    return contact;
  });
}

export async function updateContact(
  ctx: AppContext,
  contactId: string,
  input: Partial<ContactInput>,
): Promise<Contact> {
  assertCanWrite(ctx);
  const parsed = contactUpdateSchema.parse(input);
  return withUserContext(ctx.userId, async (sql) => {
    const current = await sql.query(`select * from contacts where broker_id = $1 and id = $2`, [
      ctx.orgId,
      contactId,
    ]);
    if (current.rows.length === 0) throw new NotFoundError("Contact");

    const result = await sql.query(
      `update contacts set
         name = coalesce($3, name),
         phone = coalesce($4, phone),
         company_name = case when $5::boolean then $6 else company_name end,
         address = case when $7::boolean then $8 else address end,
         roles = coalesce($9::contact_role[], roles),
         notes = case when $10::boolean then $11 else notes end
       where broker_id = $1 and id = $2
       returning *`,
      [
        ctx.orgId,
        contactId,
        parsed.name ?? null,
        parsed.phone ?? null,
        "companyName" in parsed,
        parsed.companyName ?? null,
        "address" in parsed,
        parsed.address ?? null,
        parsed.roles ? toPgArray(parsed.roles) : null,
        "notes" in parsed,
        parsed.notes ?? null,
      ],
    );
    if (result.rows.length === 0) throw new NotFoundError("Contact");
    await audit(sql, ctx, "contact.updated", "contact", contactId, {
      changed: Object.keys(parsed),
    });
    return mapContact(result.rows[0]);
  });
}

export async function getContact(ctx: AppContext, contactId: string): Promise<ContactWithCounts> {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(`${CONTACT_SELECT} where c.broker_id = $1 and c.id = $2`, [
      ctx.orgId,
      contactId,
    ]);
    if (result.rows.length === 0) throw new NotFoundError("Contact");
    return toContactWithCounts(result.rows[0]);
  });
}

export interface ContactSearch {
  q?: string;
  role?: ContactRole;
  limit?: number;
}

export async function searchContacts(
  ctx: AppContext,
  options: ContactSearch = {},
): Promise<ContactWithCounts[]> {
  const query = (options.q ?? "").trim();
  const digits = query.replace(/\D/g, "");
  const role = options.role ? contactRoleSchema.parse(options.role) : null;
  const limit = Math.min(Math.max(options.limit ?? 25, 1), 100);

  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `${CONTACT_SELECT}
       where c.broker_id = $1
         and (
           $2 = ''
           or c.name ilike '%' || $2 || '%'
           or coalesce(c.company_name, '') ilike '%' || $2 || '%'
           or ($3 <> '' and coalesce(c.phone_normalized, '') like '%' || $3 || '%')
         )
         and ($4::text is null or $4 = any(c.roles::text[]))
       order by c.name
       limit $5`,
      [ctx.orgId, query, digits, role, limit],
    );
    return result.rows.map(toContactWithCounts);
  });
}

/** Paginated contact search for the API. Same filters as `searchContacts`. */
export async function searchContactsPage(
  ctx: AppContext,
  options: ContactSearch & PageParams = {},
): Promise<Page<ContactWithCounts>> {
  const query = (options.q ?? "").trim();
  const digits = query.replace(/\D/g, "");
  const role = options.role ? contactRoleSchema.parse(options.role) : null;
  const { limit, offset } = clampPage(options, PAGE_LIMITS.contacts);

  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `select c.*,
              (select count(*)::int from shipments s
               where s.broker_id = c.broker_id
                 and (s.dealer_contact_id = c.id or s.truck_owner_contact_id = c.id)) as shipment_count,
              count(*) over() as total_count
       from contacts c
       where c.broker_id = $1
         and (
           $2 = ''
           or c.name ilike '%' || $2 || '%'
           or coalesce(c.company_name, '') ilike '%' || $2 || '%'
           or ($3 <> '' and coalesce(c.phone_normalized, '') like '%' || $3 || '%')
         )
         and ($4::text is null or $4 = any(c.roles::text[]))
       order by c.name, c.id
       limit $5 offset $6`,
      [ctx.orgId, query, digits, role, limit, offset],
    );
    const total = result.rows.length > 0 ? Number(result.rows[0].total_count) : 0;
    return pageOf(result.rows.map(toContactWithCounts), total, limit, offset);
  });
}

/** Add a role without creating a second contact. */
export async function ensureContactRole(
  sql: SqlClient,
  ctx: AppContext,
  contactId: string,
  role: ContactRole,
): Promise<Contact> {
  const result = await sql.query(
    `update contacts set roles = case
       when $3::contact_role = any(roles) then roles
       else array_append(roles, $3::contact_role) end
     where broker_id = $1 and id = $2
     returning *`,
    [ctx.orgId, contactId, role],
  );
  if (result.rows.length === 0) throw new UserFacingError(`Contact ${contactId} was not found.`);
  return mapContact(result.rows[0]);
}

function toContactWithCounts(row: Row): ContactWithCounts {
  return { ...mapContact(row), shipmentCount: Number(row.shipment_count ?? 0) };
}

/** Postgres enum-array literal, e.g. {dealer,truck_owner}. Values are validated roles, not user text. */
export function toPgArray(values: string[]): string {
  return `{${values.join(",")}}`;
}
