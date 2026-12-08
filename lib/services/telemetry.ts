/**
 * Recording distance and fuel by hand (Module C & E, no hardware required).
 *
 * Every row keeps its `source`, so a manual figure is never displayed as if it
 * came from a sensor.
 */

import { withUserContext } from "@/lib/db/connection";
import { num } from "@/lib/db/map";
import type { AppContext } from "@/lib/auth/context";
import { UserFacingError, NotFoundError } from "./errors";

export interface FuelReadingInput {
  vehicleId: string;
  recordedAt: Date;
  fuelLitres?: number;
  tankPercentage?: number;
  source: "manual" | "simulated" | "fuel_sensor" | "ecu";
  quality: "good" | "estimated" | "suspect" | "invalid";
  notes?: string;
}

export async function addFuelReading(ctx: AppContext, input: FuelReadingInput): Promise<number> {
  return withUserContext(ctx.userId, async (sql) => {
    const vehicle = await sql.query<{ tank_capacity_litres: number | null }>(
      `select tank_capacity_litres from vehicles where org_id = $1 and id = $2`,
      [ctx.orgId, input.vehicleId],
    );
    if (vehicle.rows.length === 0) throw new NotFoundError("Vehicle");

    const capacity = num(vehicle.rows[0].tank_capacity_litres);

    let litres = input.fuelLitres;
    if (litres === undefined && input.tankPercentage !== undefined) {
      if (!capacity) {
        throw new UserFacingError(
          "This vehicle has no tank capacity recorded, so a percentage cannot be converted to litres.",
        );
      }
      litres = (input.tankPercentage / 100) * capacity;
    }
    if (litres === undefined) {
      throw new UserFacingError("Enter the fuel level in litres or as a percentage of the tank.");
    }
    if (capacity && litres > capacity * 1.05) {
      throw new UserFacingError(
        `That is more fuel than the tank holds (${capacity} L). Check the reading or the tank capacity.`,
      );
    }

    const result = await sql.query<{ id: string }>(
      `insert into fuel_readings (org_id, vehicle_id, recorded_at, fuel_litres, tank_percentage, source, quality, notes)
       values ($1,$2,$3,$4,$5,$6,$7,$8)
       on conflict (vehicle_id, recorded_at, source) do update
         set fuel_litres = excluded.fuel_litres,
             tank_percentage = excluded.tank_percentage,
             quality = excluded.quality,
             notes = excluded.notes
       returning id`,
      [
        ctx.orgId,
        input.vehicleId,
        input.recordedAt.toISOString(),
        litres,
        input.tankPercentage ?? (capacity ? (litres / capacity) * 100 : null),
        input.source,
        input.quality,
        input.notes ?? null,
      ],
    );
    return Number(result.rows[0].id);
  });
}

export interface TripInput {
  vehicleId: string;
  driverId?: string;
  startedAt: Date;
  endedAt: Date;
  distanceKm: number;
  startLocation?: string;
  endLocation?: string;
  source: "manual" | "simulated";
  notes?: string;
}

export async function addTrip(ctx: AppContext, input: TripInput): Promise<string> {
  if (input.endedAt < input.startedAt) {
    throw new UserFacingError("A trip cannot end before it starts.");
  }
  if (input.distanceKm < 0) {
    throw new UserFacingError("Distance cannot be negative.");
  }

  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query<{ id: string }>(
      `insert into trips (org_id, vehicle_id, driver_id, started_at, ended_at, distance_km,
                          start_location, end_location, status, data_source, notes)
       values ($1,$2,$3,$4,$5,$6,$7,$8,'completed',$9,$10) returning id`,
      [
        ctx.orgId,
        input.vehicleId,
        input.driverId ?? null,
        input.startedAt.toISOString(),
        input.endedAt.toISOString(),
        input.distanceKm,
        input.startLocation ?? null,
        input.endLocation ?? null,
        input.source,
        input.notes ?? null,
      ],
    );
    return result.rows[0].id;
  });
}

/** Records an odometer reading and derives distance since the previous one. */
export async function recordOdometer(
  ctx: AppContext,
  input: { vehicleId: string; odometerKm: number; recordedAt: Date },
): Promise<{ distanceKm: number | null }> {
  return withUserContext(ctx.userId, async (sql) => {
    const vehicle = await sql.query<{ odometer_km: number | null }>(
      `select odometer_km from vehicles where org_id = $1 and id = $2`,
      [ctx.orgId, input.vehicleId],
    );
    if (vehicle.rows.length === 0) throw new NotFoundError("Vehicle");

    const previous = num(vehicle.rows[0].odometer_km);
    if (previous !== null && input.odometerKm < previous) {
      throw new UserFacingError(
        `The odometer reading (${input.odometerKm} km) is lower than the last recorded ${previous} km. Check for a meter reset or a typo.`,
      );
    }

    await sql.query(
      `update vehicles set odometer_km = $3, last_seen_at = $4, status = 'active'
       where org_id = $1 and id = $2`,
      [ctx.orgId, input.vehicleId, input.odometerKm, input.recordedAt.toISOString()],
    );

    const distanceKm = previous === null ? null : Math.round((input.odometerKm - previous) * 100) / 100;
    return { distanceKm };
  });
}

export interface FuelReadingRow {
  id: number;
  recordedAt: string;
  fuelLitres: number | null;
  tankPercentage: number | null;
  source: string;
  quality: string;
  notes: string | null;
}

export async function listFuelReadings(
  ctx: AppContext,
  options: { vehicleId?: string; limit?: number } = {},
): Promise<FuelReadingRow[]> {
  return withUserContext(ctx.userId, async (sql) => {
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 500);
    const params: unknown[] = [ctx.orgId];
    let filter = "";
    if (options.vehicleId) {
      params.push(options.vehicleId);
      filter = ` and f.vehicle_id = $2`;
    }
    params.push(limit);
    const result = await sql.query(
      `select f.id, f.recorded_at, f.fuel_litres, f.tank_percentage, f.source, f.quality, f.notes
       from fuel_readings f
       where f.org_id = $1${filter}
       order by f.recorded_at desc
       limit $${params.length}`,
      params,
    );
    return result.rows.map((row) => ({
      id: Number(row.id),
      recordedAt: new Date(row.recorded_at as string | Date).toISOString(),
      fuelLitres: num(row.fuel_litres),
      tankPercentage: num(row.tank_percentage),
      source: String(row.source),
      quality: String(row.quality),
      notes: (row.notes as string | null) ?? null,
    }));
  });
}

export interface TripRow {
  id: string;
  vehicleId: string;
  registrationNumber: string;
  driverName: string | null;
  startedAt: string;
  endedAt: string | null;
  distanceKm: number;
  status: string;
  source: string;
  startLocation: string | null;
  endLocation: string | null;
}

export async function listTrips(
  ctx: AppContext,
  options: { vehicleId?: string; days?: number } = {},
): Promise<TripRow[]> {
  const days = options.days ?? 30;
  return withUserContext(ctx.userId, async (sql) => {
    const params: unknown[] = [ctx.orgId, new Date(Date.now() - days * 86_400_000).toISOString()];
    let filter = "";
    if (options.vehicleId) {
      params.push(options.vehicleId);
      filter = ` and t.vehicle_id = $3`;
    }
    const result = await sql.query(
      `select t.*, v.registration_number, d.name as driver_name
       from trips t
       join vehicles v on v.id = t.vehicle_id
       left join drivers d on d.id = t.driver_id
       where t.org_id = $1 and t.started_at >= $2${filter}
       order by t.started_at desc
       limit 200`,
      params,
    );
    return result.rows.map((row) => ({
      id: String(row.id),
      vehicleId: String(row.vehicle_id),
      registrationNumber: String(row.registration_number),
      driverName: (row.driver_name as string | null) ?? null,
      startedAt: new Date(row.started_at as string | Date).toISOString(),
      endedAt: row.ended_at ? new Date(row.ended_at as string | Date).toISOString() : null,
      distanceKm: num(row.distance_km) ?? 0,
      status: String(row.status),
      source: String(row.data_source),
      startLocation: (row.start_location as string | null) ?? null,
      endLocation: (row.end_location as string | null) ?? null,
    }));
  });
}
