/** Driver management (Module B) and driver-to-vehicle assignment. */

import { withUserContext } from "@/lib/db/connection";
import { iso, num, str } from "@/lib/db/map";
import type { AppContext } from "@/lib/auth/context";
import { NotFoundError } from "./errors";

export interface DriverSummary {
  id: string;
  name: string;
  contactNumber: string;
  licenseNumber: string | null;
  status: "available" | "on_trip" | "inactive";
  isActive: boolean;
  notes: string | null;
  vehicleId: string | null;
  vehicleRegistration: string | null;
  tripsCount: number;
  totalDistanceKm: number;
  lastTripAt: string | null;
}

export async function listDrivers(
  ctx: AppContext,
  options: { includeInactive?: boolean } = {},
): Promise<DriverSummary[]> {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `select d.*, v.id as vehicle_id, v.registration_number as vehicle_registration,
              coalesce(t.trips_count, 0) as trips_count,
              coalesce(t.total_distance, 0) as total_distance,
              t.last_trip_at
       from drivers d
       left join vehicles v on v.assigned_driver_id = d.id and v.is_active
       left join lateral (
         select count(*)::int as trips_count,
                coalesce(sum(distance_km), 0) as total_distance,
                max(started_at) as last_trip_at
         from trips tr where tr.driver_id = d.id
       ) t on true
       where d.org_id = $1 ${options.includeInactive ? "" : "and d.is_active"}
       order by d.is_active desc, d.name`,
      [ctx.orgId],
    );

    return result.rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      contactNumber: String(row.contact_number),
      licenseNumber: (row.license_number as string | null) ?? null,
      status: str(row.status, "available") as DriverSummary["status"],
      isActive: row.is_active !== false,
      notes: (row.notes as string | null) ?? null,
      vehicleId: (row.vehicle_id as string | null) ?? null,
      vehicleRegistration: (row.vehicle_registration as string | null) ?? null,
      tripsCount: num(row.trips_count) ?? 0,
      totalDistanceKm: num(row.total_distance) ?? 0,
      lastTripAt: iso(row.last_trip_at),
    }));
  });
}

export async function getDriver(ctx: AppContext, driverId: string): Promise<DriverSummary | null> {
  const all = await listDrivers(ctx, { includeInactive: true });
  return all.find((d) => d.id === driverId) ?? null;
}

export interface DriverInput {
  name: string;
  contactNumber: string;
  licenseNumber?: string;
  notes?: string;
}

export async function createDriver(ctx: AppContext, input: DriverInput): Promise<string> {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query<{ id: string }>(
      `insert into drivers (org_id, name, contact_number, license_number, notes)
       values ($1,$2,$3,$4,$5) returning id`,
      [ctx.orgId, input.name, input.contactNumber, input.licenseNumber ?? null, input.notes ?? null],
    );
    const id = result.rows[0].id;
    await sql.query(
      `insert into audit_logs (org_id, user_id, action, entity, entity_id) values ($1,$2,'driver.created','driver',$3)`,
      [ctx.orgId, ctx.userId, id],
    );
    return id;
  });
}

export async function updateDriver(ctx: AppContext, driverId: string, input: DriverInput): Promise<void> {
  await withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `update drivers set name = $3, contact_number = $4, license_number = $5, notes = $6
       where org_id = $1 and id = $2 returning id`,
      [ctx.orgId, driverId, input.name, input.contactNumber, input.licenseNumber ?? null, input.notes ?? null],
    );
    if (result.rows.length === 0) throw new NotFoundError("Driver");
  });
}

export async function setDriverActive(ctx: AppContext, driverId: string, active: boolean): Promise<void> {
  await withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `update drivers set is_active = $3, status = $4 where org_id = $1 and id = $2 returning id`,
      [ctx.orgId, driverId, active, active ? "available" : "inactive"],
    );
    if (result.rows.length === 0) throw new NotFoundError("Driver");
    if (!active) {
      await sql.query(
        `update vehicles set assigned_driver_id = null where org_id = $1 and assigned_driver_id = $2`,
        [ctx.orgId, driverId],
      );
    }
  });
}

/** Assign a driver to a vehicle, clearing them from any vehicle they held. */
export async function assignDriverToVehicle(
  ctx: AppContext,
  driverId: string,
  vehicleId: string | null,
): Promise<void> {
  await withUserContext(ctx.userId, async (sql) => {
    await sql.query(
      `update vehicles set assigned_driver_id = null where org_id = $1 and assigned_driver_id = $2`,
      [ctx.orgId, driverId],
    );
    if (vehicleId) {
      const result = await sql.query(
        `update vehicles set assigned_driver_id = $3 where org_id = $1 and id = $2 returning id`,
        [ctx.orgId, vehicleId, driverId],
      );
      if (result.rows.length === 0) throw new NotFoundError("Vehicle");
    }
  });
}
