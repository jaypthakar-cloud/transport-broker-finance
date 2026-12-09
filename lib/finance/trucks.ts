/**
 * Trucks.
 *
 * A truck owner may own many trucks. Registration numbers are normalised in
 * the database, so "GJ 01 AB 1234" and "gj-01-ab-1234" are the same truck.
 */

import { withUserContext, type SqlClient } from "@/lib/db/connection";
import type { AppContext } from "@/lib/auth/context";
import { mapTruck } from "./map";
import { truckInputSchema, truckUpdateSchema } from "./schemas";
import type { Truck } from "./types";
import { audit, requireBrokerRow } from "./brokers";
import { ensureContactRole } from "./contacts";
import { NotFoundError, UserFacingError } from "@/lib/services/errors";
import { assertCanWrite } from "./access";

const TRUCK_SELECT = `
  select t.*, c.name as owner_name, c.phone as owner_phone
  from trucks t
  join contacts c on c.id = t.owner_contact_id and c.broker_id = t.broker_id
`;

export interface TruckInput {
  registrationNumber: string;
  ownerContactId: string;
  vehicleType?: string | null;
  notes?: string | null;
}

export async function createTruck(ctx: AppContext, input: TruckInput): Promise<Truck> {
  assertCanWrite(ctx);
  const parsed = truckInputSchema.parse(input);
  return withUserContext(ctx.userId, async (sql) => {
    await requireBrokerRow(sql, ctx.orgId);
    await ensureContactRole(sql, ctx, parsed.ownerContactId, "truck_owner");

    let result;
    try {
      result = await sql.query(
        `insert into trucks (broker_id, owner_contact_id, registration_number, vehicle_type, notes)
         values ($1, $2, $3, $4, $5)
         returning *`,
        [ctx.orgId, parsed.ownerContactId, parsed.registrationNumber, parsed.vehicleType ?? null, parsed.notes ?? null],
      );
    } catch (error) {
      throw translate(error);
    }

    const id = String(result.rows[0].id);
    await audit(sql, ctx, "truck.created", "truck", id, {
      registrationNumber: parsed.registrationNumber,
      ownerContactId: parsed.ownerContactId,
    });
    return readTruck(sql, ctx.orgId, id);
  });
}

export async function updateTruck(
  ctx: AppContext,
  truckId: string,
  input: Partial<TruckInput>,
): Promise<Truck> {
  assertCanWrite(ctx);
  const parsed = truckUpdateSchema.parse(input);
  return withUserContext(ctx.userId, async (sql) => {
    if (parsed.ownerContactId) {
      const current = await sql.query(
        `select owner_contact_id from trucks where broker_id = $1 and id = $2`,
        [ctx.orgId, truckId],
      );
      if (current.rows.length === 0) throw new NotFoundError("Truck");
      if (String(current.rows[0].owner_contact_id) !== parsed.ownerContactId) {
        const used = await sql.query(
          `select 1 from shipments where broker_id = $1 and truck_id = $2 limit 1`,
          [ctx.orgId, truckId],
        );
        if (used.rows.length > 0) {
          throw new UserFacingError(
            "This truck is used by a shipment, so its owner cannot be changed. Keep the truck with its owner, or create a second truck for the new owner.",
          );
        }
      }
      await ensureContactRole(sql, ctx, parsed.ownerContactId, "truck_owner");
    }
    let result;
    try {
      result = await sql.query(
        `update trucks set
           registration_number = coalesce($3, registration_number),
           owner_contact_id = coalesce($4, owner_contact_id),
           vehicle_type = case when $5::boolean then $6 else vehicle_type end,
           notes = case when $7::boolean then $8 else notes end
         where broker_id = $1 and id = $2
         returning id`,
        [
          ctx.orgId,
          truckId,
          parsed.registrationNumber ?? null,
          parsed.ownerContactId ?? null,
          "vehicleType" in parsed,
          parsed.vehicleType ?? null,
          "notes" in parsed,
          parsed.notes ?? null,
        ],
      );
    } catch (error) {
      throw translate(error);
    }
    if (result.rows.length === 0) throw new NotFoundError("Truck");
    await audit(sql, ctx, "truck.updated", "truck", truckId, { changed: Object.keys(parsed) });
    return readTruck(sql, ctx.orgId, truckId);
  });
}

export async function getTruck(ctx: AppContext, truckId: string): Promise<Truck> {
  return withUserContext(ctx.userId, (sql) => readTruck(sql, ctx.orgId, truckId));
}

export async function searchTrucks(
  ctx: AppContext,
  options: { q?: string; ownerContactId?: string; limit?: number } = {},
): Promise<Truck[]> {
  const query = (options.q ?? "").trim();
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `${TRUCK_SELECT}
       where t.broker_id = $1
         and ($2 = '' or t.registration_normalized like '%' || upper(regexp_replace($2, '[^A-Za-z0-9]', '', 'g')) || '%'
              or c.name ilike '%' || $2 || '%')
         and ($3::uuid is null or t.owner_contact_id = $3)
       order by t.registration_number
       limit $4`,
      [ctx.orgId, query, options.ownerContactId ?? null, limit],
    );
    return result.rows.map(mapTruck);
  });
}

async function readTruck(sql: SqlClient, brokerId: string, truckId: string): Promise<Truck> {
  const result = await sql.query(`${TRUCK_SELECT} where t.broker_id = $1 and t.id = $2`, [
    brokerId,
    truckId,
  ]);
  if (result.rows.length === 0) throw new NotFoundError("Truck");
  return mapTruck(result.rows[0]);
}

function translate(error: unknown): Error {
  const err = error as { code?: string; constraint?: string; message?: string };
  if (err.code === "23505") {
    return new UserFacingError("A truck with this registration number already exists.");
  }
  if (err.code === "23503") {
    return new UserFacingError("The selected truck owner was not found.");
  }
  return error instanceof Error ? error : new Error("Could not save the truck.");
}
