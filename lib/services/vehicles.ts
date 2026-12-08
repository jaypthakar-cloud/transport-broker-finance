/**
 * Fleet management (Module A).
 *
 * A vehicle is usable with no GPS and no fuel sensor: hardware fields are
 * derived from the device registry, never required.
 */

import { withUserContext, type SqlClient, type Row } from "@/lib/db/connection";
import { iso, num, str } from "@/lib/db/map";
import type { AppContext } from "@/lib/auth/context";
import type { DataSource } from "@/lib/domain/types";
import { NotFoundError } from "./errors";

export type VehicleCategory = "lcv" | "mcv" | "hcv" | "trailer" | "tanker" | "tipper" | "other";
export type VehicleStatus = "active" | "idle" | "offline" | "maintenance" | "inactive";

export interface VehicleSummary {
  id: string;
  registrationNumber: string;
  manufacturer: string | null;
  model: string | null;
  manufacturingYear: number | null;
  category: VehicleCategory;
  fuelType: string;
  tankCapacityLitres: number | null;
  expectedMileageKmpl: number | null;
  status: VehicleStatus;
  isActive: boolean;
  assignedDriverId: string | null;
  assignedDriverName: string | null;
  lastLat: number | null;
  lastLng: number | null;
  lastLocationAt: string | null;
  lastSeenAt: string | null;
  notes: string | null;
  currentFuelLitres: number | null;
  currentFuelAt: string | null;
  currentFuelSource: DataSource | null;
  gpsDeviceCount: number;
  fuelSensorCount: number;
}

function mapVehicle(row: Row): VehicleSummary {
  return {
    id: String(row.id),
    registrationNumber: String(row.registration_number),
    manufacturer: (row.manufacturer as string | null) ?? null,
    model: (row.model as string | null) ?? null,
    manufacturingYear: num(row.manufacturing_year),
    category: str(row.category, "hcv") as VehicleCategory,
    fuelType: str(row.fuel_type, "diesel"),
    tankCapacityLitres: num(row.tank_capacity_litres),
    expectedMileageKmpl: num(row.expected_mileage_kmpl),
    status: str(row.status, "active") as VehicleStatus,
    isActive: row.is_active !== false,
    assignedDriverId: (row.assigned_driver_id as string | null) ?? null,
    assignedDriverName: (row.driver_name as string | null) ?? null,
    lastLat: num(row.last_lat),
    lastLng: num(row.last_lng),
    lastLocationAt: iso(row.last_location_at),
    lastSeenAt: iso(row.last_seen_at),
    notes: (row.notes as string | null) ?? null,
    currentFuelLitres: num(row.current_fuel_litres),
    currentFuelAt: iso(row.current_fuel_at),
    currentFuelSource: (row.current_fuel_source as DataSource | null) ?? null,
    gpsDeviceCount: num(row.gps_device_count) ?? 0,
    fuelSensorCount: num(row.fuel_sensor_count) ?? 0,
  };
}

const VEHICLE_SELECT = `
  select v.*,
         d.name as driver_name,
         fr.fuel_litres as current_fuel_litres,
         fr.recorded_at as current_fuel_at,
         fr.source as current_fuel_source,
         (select count(*)::int from gps_devices g where g.vehicle_id = v.id and g.is_active) as gps_device_count,
         (select count(*)::int from fuel_sensors s where s.vehicle_id = v.id and s.is_active) as fuel_sensor_count
  from vehicles v
  left join drivers d on d.id = v.assigned_driver_id
  left join lateral (
    select f.fuel_litres, f.recorded_at, f.source
    from fuel_readings f
    where f.vehicle_id = v.id
    order by f.recorded_at desc
    limit 1
  ) fr on true
`;

export async function listVehicles(
  ctx: AppContext,
  options: { includeInactive?: boolean } = {},
): Promise<VehicleSummary[]> {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `${VEHICLE_SELECT}
       where v.org_id = $1 ${options.includeInactive ? "" : "and v.is_active"}
       order by v.registration_number`,
      [ctx.orgId],
    );
    return result.rows.map(mapVehicle);
  });
}

export async function getVehicle(ctx: AppContext, vehicleId: string): Promise<VehicleSummary> {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(`${VEHICLE_SELECT} where v.org_id = $1 and v.id = $2`, [
      ctx.orgId,
      vehicleId,
    ]);
    if (result.rows.length === 0) throw new NotFoundError("Vehicle");
    return mapVehicle(result.rows[0]);
  });
}

export interface VehicleInput {
  registrationNumber: string;
  manufacturer?: string;
  model?: string;
  manufacturingYear?: number;
  category: VehicleCategory;
  fuelType: string;
  tankCapacityLitres: number;
  expectedMileageKmpl: number;
  assignedDriverId?: string;
  notes?: string;
}

export async function createVehicle(ctx: AppContext, input: VehicleInput): Promise<string> {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query<{ id: string }>(
      `insert into vehicles (
         org_id, registration_number, manufacturer, model, manufacturing_year, category,
         fuel_type, tank_capacity_litres, expected_mileage_kmpl, assigned_driver_id, notes, status
       ) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'active')
       returning id`,
      [
        ctx.orgId,
        input.registrationNumber,
        input.manufacturer ?? null,
        input.model ?? null,
        input.manufacturingYear ?? null,
        input.category,
        input.fuelType,
        input.tankCapacityLitres,
        input.expectedMileageKmpl,
        input.assignedDriverId ?? null,
        input.notes ?? null,
      ],
    );
    const id = result.rows[0].id;
    await audit(sql, ctx, "vehicle.created", "vehicle", id, {
      registrationNumber: input.registrationNumber,
    });
    return id;
  });
}

export async function updateVehicle(
  ctx: AppContext,
  vehicleId: string,
  input: VehicleInput,
): Promise<void> {
  await withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `update vehicles set
         registration_number = $3,
         manufacturer = $4,
         model = $5,
         manufacturing_year = $6,
         category = $7,
         fuel_type = $8,
         tank_capacity_litres = $9,
         expected_mileage_kmpl = $10,
         assigned_driver_id = $11,
         notes = $12
       where org_id = $1 and id = $2
       returning id`,
      [
        ctx.orgId,
        vehicleId,
        input.registrationNumber,
        input.manufacturer ?? null,
        input.model ?? null,
        input.manufacturingYear ?? null,
        input.category,
        input.fuelType,
        input.tankCapacityLitres,
        input.expectedMileageKmpl,
        input.assignedDriverId ?? null,
        input.notes ?? null,
      ],
    );
    if (result.rows.length === 0) throw new NotFoundError("Vehicle");
    await audit(sql, ctx, "vehicle.updated", "vehicle", vehicleId, {});
  });
}

export async function setVehicleActive(
  ctx: AppContext,
  vehicleId: string,
  active: boolean,
): Promise<void> {
  await withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `update vehicles set is_active = $3, status = $4
       where org_id = $1 and id = $2 returning id`,
      [ctx.orgId, vehicleId, active, active ? "active" : "inactive"],
    );
    if (result.rows.length === 0) throw new NotFoundError("Vehicle");
    await audit(sql, ctx, active ? "vehicle.activated" : "vehicle.deactivated", "vehicle", vehicleId, {});
  });
}

export async function assignDriver(
  ctx: AppContext,
  vehicleId: string,
  driverId: string | null,
): Promise<void> {
  await withUserContext(ctx.userId, async (sql) => {
    if (driverId) {
      const driver = await sql.query(
        `select id from drivers where org_id = $1 and id = $2 and is_active`,
        [ctx.orgId, driverId],
      );
      if (driver.rows.length === 0) throw new NotFoundError("Driver");
    }
    const result = await sql.query(
      `update vehicles set assigned_driver_id = $3 where org_id = $1 and id = $2 returning id`,
      [ctx.orgId, vehicleId, driverId],
    );
    if (result.rows.length === 0) throw new NotFoundError("Vehicle");
    await audit(sql, ctx, "vehicle.driver_assigned", "vehicle", vehicleId, { driverId });
  });
}

async function audit(
  sql: SqlClient,
  ctx: AppContext,
  action: string,
  entity: string,
  entityId: string,
  details: Record<string, unknown>,
): Promise<void> {
  await sql.query(
    `insert into audit_logs (org_id, user_id, action, entity, entity_id, details)
     values ($1,$2,$3,$4,$5,$6::jsonb)`,
    [ctx.orgId, ctx.userId, action, entity, entityId, JSON.stringify(details)],
  );
}
