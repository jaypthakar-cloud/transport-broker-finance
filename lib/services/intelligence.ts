/**
 * Fuel Intelligence service (Module D) and detection orchestration (Module G).
 *
 * The maths lives in lib/domain and is unit tested; this file only supplies it
 * with data from Postgres and stores the results. Keeping the two apart is why
 * the same engine can serve a dashboard, a report or a nightly job.
 */

import { withUserContext, type SqlClient } from "@/lib/db/connection";
import { iso, num } from "@/lib/db/map";
import type { AppContext } from "@/lib/auth/context";
import { computeFuelConsumption } from "@/lib/domain/fuel";
import { recentPeriods, type PeriodRange } from "@/lib/domain/periods";
import type { PeriodType, ConsumptionQuality } from "@/lib/domain/types";
import {
  detectDeviceDisconnection,
  detectErraticFluctuation,
  detectExcessConsumption,
  detectMileageDeviation,
  detectStationaryFuelLoss,
  detectSuddenFuelDrop,
  type DetectedAnomaly,
  type LevelReading,
} from "@/lib/domain/anomalies";
import { persistAnomalies } from "./anomalyStore";
import { NotFoundError } from "./errors";

export interface FuelPeriodRecord {
  vehicleId: string;
  registrationNumber: string;
  periodType: PeriodType;
  periodStart: string;
  periodEnd: string;
  distanceKm: number;
  expectedLitres: number | null;
  actualLitres: number | null;
  varianceLitres: number | null;
  variancePercent: number | null;
  expectedMileageKmpl: number | null;
  actualMileageKmpl: number | null;
  quality: ConsumptionQuality;
  fuelAddedLitres: number;
  openingLitres: number | null;
  closingLitres: number | null;
  readingsCount: number;
  warnings: string[];
}

interface VehicleRow {
  id: string;
  registration_number: string;
  tank_capacity_litres: number | null;
  expected_mileage_kmpl: number | null;
  assigned_driver_id: string | null;
}

interface RangeFigures {
  gpsCount: number;
  gpsKm: number;
  tripKm: number;
  fuelAdded: number;
  fuelReadings: number;
  opening: { litres: number | null; at: string | null; source: string | null; quality: string | null };
  closing: { litres: number | null; at: string | null; source: string | null; quality: string | null };
}

async function loadRangeFigures(
  sql: SqlClient,
  orgId: string,
  vehicleId: string,
  range: PeriodRange,
): Promise<RangeFigures> {
  const start = range.start.toISOString();
  const end = range.end.toISOString();

  const gps = await sql.query<{ gps_count: number; gps_km: number }>(
    `select count(*)::int as gps_count, coalesce(sum(distance_delta_km), 0) as gps_km
     from gps_readings
     where org_id = $1 and vehicle_id = $2 and recorded_at >= $3 and recorded_at < $4`,
    [orgId, vehicleId, start, end],
  );

  const trips = await sql.query<{ trip_km: number }>(
    `select coalesce(sum(distance_km), 0) as trip_km
     from trips
     where org_id = $1 and vehicle_id = $2 and started_at >= $3 and started_at < $4
       and status <> 'abandoned'`,
    [orgId, vehicleId, start, end],
  );

  const added = await sql.query<{ fuel_added: number }>(
    `select coalesce(sum(claimed_litres), 0) as fuel_added
     from refuelling_events
     where org_id = $1 and vehicle_id = $2 and occurred_at >= $3 and occurred_at < $4
       and verification_status <> 'rejected'`,
    [orgId, vehicleId, start, end],
  );

  const fuelCount = await sql.query<{ n: number }>(
    `select count(*)::int as n from fuel_readings
     where org_id = $1 and vehicle_id = $2 and recorded_at >= $3 and recorded_at < $4`,
    [orgId, vehicleId, start, end],
  );

  const opening = await sql.query<{ fuel_litres: number | null; recorded_at: string; source: string; quality: string }>(
    `select fuel_litres, recorded_at, source, quality from fuel_readings
     where org_id = $1 and vehicle_id = $2 and recorded_at <= $3 and fuel_litres is not null
     order by recorded_at desc limit 1`,
    [orgId, vehicleId, start],
  );

  const closing = await sql.query<{ fuel_litres: number | null; recorded_at: string; source: string; quality: string }>(
    `select fuel_litres, recorded_at, source, quality from fuel_readings
     where org_id = $1 and vehicle_id = $2 and recorded_at < $3 and fuel_litres is not null
     order by recorded_at desc limit 1`,
    [orgId, vehicleId, end],
  );

  const openRow = opening.rows[0];
  const closeRow = closing.rows[0];

  return {
    gpsCount: num(gps.rows[0]?.gps_count) ?? 0,
    gpsKm: num(gps.rows[0]?.gps_km) ?? 0,
    tripKm: num(trips.rows[0]?.trip_km) ?? 0,
    fuelAdded: num(added.rows[0]?.fuel_added) ?? 0,
    fuelReadings: num(fuelCount.rows[0]?.n) ?? 0,
    opening: {
      litres: num(openRow?.fuel_litres),
      at: iso(openRow?.recorded_at),
      source: openRow?.source ?? null,
      quality: openRow?.quality ?? null,
    },
    closing: {
      litres: num(closeRow?.fuel_litres),
      at: iso(closeRow?.recorded_at),
      source: closeRow?.source ?? null,
      quality: closeRow?.quality ?? null,
    },
  };
}

/**
 * Distance rule: GPS-derived distance wins when the vehicle reported GPS in the
 * period (it is measured, not typed), otherwise manually logged trip distance is
 * used. Using both would double count.
 */
function pickDistance(figures: RangeFigures): { distanceKm: number; fromGps: boolean } {
  if (figures.gpsCount > 0) return { distanceKm: figures.gpsKm, fromGps: true };
  return { distanceKm: figures.tripKm, fromGps: false };
}

async function computeAndStorePeriod(
  sql: SqlClient,
  orgId: string,
  vehicle: VehicleRow,
  range: PeriodRange,
  periodType: PeriodType,
): Promise<FuelPeriodRecord> {
  const figures = await loadRangeFigures(sql, orgId, vehicle.id, range);
  const { distanceKm, fromGps } = pickDistance(figures);

  const openingValid =
    figures.opening.litres !== null && figures.closing.litres !== null && figures.opening.at !== figures.closing.at;

  const result = computeFuelConsumption({
    distanceKm,
    expectedMileageKmpl: num(vehicle.expected_mileage_kmpl) ?? 0,
    openingLitres: openingValid ? figures.opening.litres : null,
    fuelAddedLitres: figures.fuelAdded,
    closingLitres: openingValid ? figures.closing.litres : null,
    tankCapacityLitres: num(vehicle.tank_capacity_litres),
  });

  const warnings = [...result.warnings];
  if (!fromGps && distanceKm > 0) {
    warnings.push("Distance came from manually logged trips because no GPS data was received.");
  }
  if (!openingValid) {
    warnings.push("Fuel level readings do not bracket this period, so actual consumption cannot be measured.");
  }

  let quality: ConsumptionQuality = "estimated";
  if (result.actualLitres === null) quality = "insufficient";
  else if (
    figures.closing.source === "fuel_sensor" &&
    figures.closing.quality === "good" &&
    figures.opening.source === "fuel_sensor"
  ) {
    quality = "verified";
  }
  if (fromGps && quality === "estimated") {
    warnings.push("Fuel figures are estimated: the readings are manual or simulated, not sensor-measured.");
  }

  const readingsCount = figures.gpsCount + figures.fuelReadings;

  await sql.query(
    `insert into fuel_consumption_records (
       org_id, vehicle_id, period_type, period_start, period_end, distance_km,
       opening_litres, fuel_added_litres, closing_litres, expected_litres, actual_litres,
       variance_litres, variance_percent, expected_mileage_kmpl, actual_mileage_kmpl,
       quality, readings_count, computed_at)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17, now())
     on conflict (vehicle_id, period_type, period_start) do update set
       period_end = excluded.period_end,
       distance_km = excluded.distance_km,
       opening_litres = excluded.opening_litres,
       fuel_added_litres = excluded.fuel_added_litres,
       closing_litres = excluded.closing_litres,
       expected_litres = excluded.expected_litres,
       actual_litres = excluded.actual_litres,
       variance_litres = excluded.variance_litres,
       variance_percent = excluded.variance_percent,
       expected_mileage_kmpl = excluded.expected_mileage_kmpl,
       actual_mileage_kmpl = excluded.actual_mileage_kmpl,
       quality = excluded.quality,
       readings_count = excluded.readings_count,
       computed_at = now()`,
    [
      orgId,
      vehicle.id,
      periodType,
      range.start.toISOString(),
      range.end.toISOString(),
      Math.round(distanceKm * 100) / 100,
      figures.opening.litres,
      figures.fuelAdded,
      figures.closing.litres,
      result.expectedLitres,
      result.actualLitres,
      result.varianceLitres,
      result.variancePercent,
      num(vehicle.expected_mileage_kmpl),
      result.actualMileageKmpl,
      quality,
      readingsCount,
    ],
  );

  return {
    vehicleId: vehicle.id,
    registrationNumber: vehicle.registration_number,
    periodType,
    periodStart: range.start.toISOString(),
    periodEnd: range.end.toISOString(),
    distanceKm: Math.round(distanceKm * 100) / 100,
    expectedLitres: result.expectedLitres,
    actualLitres: result.actualLitres,
    varianceLitres: result.varianceLitres,
    variancePercent: result.variancePercent,
    expectedMileageKmpl: num(vehicle.expected_mileage_kmpl),
    actualMileageKmpl: result.actualMileageKmpl,
    quality,
    fuelAddedLitres: figures.fuelAdded,
    openingLitres: figures.opening.litres,
    closingLitres: figures.closing.litres,
    readingsCount,
    warnings,
  };
}

async function loadVehicles(sql: SqlClient, orgId: string, vehicleId?: string): Promise<VehicleRow[]> {
  const params: unknown[] = [orgId];
  let filter = "";
  if (vehicleId) {
    params.push(vehicleId);
    filter = " and id = $2";
  }
  const result = await sql.query<VehicleRow>(
    `select id, registration_number, tank_capacity_litres, expected_mileage_kmpl, assigned_driver_id
     from vehicles where org_id = $1 and is_active${filter} order by registration_number`,
    params,
  );
  return result.rows;
}

/** Recomputes day/week/month records and runs the detection rules. */
export async function recomputeIntelligence(
  ctx: AppContext,
  options: { vehicleId?: string; days?: number; detect?: boolean } = {},
): Promise<{ vehicles: number; periods: number; anomalies: number; records: FuelPeriodRecord[] }> {
  const days = Math.min(Math.max(options.days ?? 30, 1), 120);
  const detect = options.detect !== false;

  return withUserContext(ctx.userId, async (sql) => {
    const vehicles = await loadVehicles(sql, ctx.orgId, options.vehicleId);
    if (options.vehicleId && vehicles.length === 0) throw new NotFoundError("Vehicle");

    const now = new Date();
    const dayRanges = recentPeriods("day", now, days);
    const weekRanges = recentPeriods("week", now, 5);
    const monthRanges = recentPeriods("month", now, 4);

    let periods = 0;
    let anomalyCount = 0;
    const records: FuelPeriodRecord[] = [];

    for (const vehicle of vehicles) {
      for (const range of dayRanges) {
        records.push(await computeAndStorePeriod(sql, ctx.orgId, vehicle, range, "day"));
        periods += 1;
      }
      for (const range of weekRanges) {
        await computeAndStorePeriod(sql, ctx.orgId, vehicle, range, "week");
        periods += 1;
      }
      for (const range of monthRanges) {
        await computeAndStorePeriod(sql, ctx.orgId, vehicle, range, "month");
        periods += 1;
      }

      if (detect) {
        anomalyCount += await runDetectionForVehicle(sql, ctx, vehicle, days);
      }
    }

    return { vehicles: vehicles.length, periods, anomalies: anomalyCount, records };
  });
}

/** Runs every rule for one vehicle and stores only new findings. */
async function runDetectionForVehicle(
  sql: SqlClient,
  ctx: Pick<AppContext, "orgId" | "userId">,
  vehicle: VehicleRow,
  days: number,
): Promise<number> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();

  const fuel = await sql.query<{ recorded_at: string; fuel_litres: number; quality: string }>(
    `select recorded_at, fuel_litres, quality from fuel_readings
     where org_id = $1 and vehicle_id = $2 and recorded_at >= $3 and fuel_litres is not null
     order by recorded_at`,
    [ctx.orgId, vehicle.id, since],
  );

  const gps = await sql.query<{ recorded_at: string; speed_kmh: number | null }>(
    `select recorded_at, speed_kmh from gps_readings
     where org_id = $1 and vehicle_id = $2 and recorded_at >= $3
     order by recorded_at`,
    [ctx.orgId, vehicle.id, since],
  );

  const levelReadings: LevelReading[] = fuel.rows.map((row) => ({
    litres: Number(row.fuel_litres),
    recordedAt: new Date(row.recorded_at).toISOString(),
  }));

  const stationarySamples = fuel.rows.map((row, index) => {
    const at = new Date(row.recorded_at).getTime();
    const windowStart = at - 20 * 60_000;
    const windowEnd = at + 20 * 60_000;
    let sawMoving = false;
    let sawParked = false;
    for (const ping of gps.rows) {
      const t = new Date(ping.recorded_at).getTime();
      if (t < windowStart || t > windowEnd) continue;
      const speed = num(ping.speed_kmh);
      if (speed === null) continue;
      if (speed > 5) sawMoving = true;
      if (speed <= 2) sawParked = true;
    }
    void index;
    return {
      litres: Number(row.fuel_litres),
      recordedAt: new Date(row.recorded_at).toISOString(),
      stationary: sawParked && !sawMoving ? true : sawMoving ? false : null,
    };
  });

  const detected: DetectedAnomaly[] = [];

  if (levelReadings.length >= 2) {
    detected.push(
      ...detectSuddenFuelDrop(vehicle.id, levelReadings, {
        tankCapacityLitres: num(vehicle.tank_capacity_litres),
      }),
    );
    detected.push(...detectStationaryFuelLoss(vehicle.id, stationarySamples));
    detected.push(...detectErraticFluctuation(vehicle.id, levelReadings));
  }

  const dayRecords = await sql.query<{
    period_start: string;
    expected_litres: number | null;
    actual_litres: number | null;
    variance_litres: number | null;
    variance_percent: number | null;
    distance_km: number;
    actual_mileage_kmpl: number | null;
  }>(
    `select period_start, expected_litres, actual_litres, variance_litres, variance_percent,
            distance_km, actual_mileage_kmpl
     from fuel_consumption_records
     where org_id = $1 and vehicle_id = $2 and period_type = 'day' and period_start >= $3
     order by period_start`,
    [ctx.orgId, vehicle.id, since],
  );

  const periods = dayRecords.rows
    .filter((row) => num(row.expected_litres) !== null && num(row.actual_litres) !== null)
    .map((row) => ({
      label: new Date(row.period_start).toISOString().slice(0, 10),
      periodStart: new Date(row.period_start).toISOString(),
      expectedLitres: num(row.expected_litres) ?? 0,
      actualLitres: num(row.actual_litres) ?? 0,
      varianceLitres: num(row.variance_litres) ?? 0,
      variancePercent: num(row.variance_percent),
    }));

  if (periods.length > 0) {
    detected.push(...detectExcessConsumption(vehicle.id, periods));
  }

  for (const row of dayRecords.rows) {
    const mileage = num(row.actual_mileage_kmpl);
    const expected = num(vehicle.expected_mileage_kmpl);
    if (mileage === null || expected === null) continue;
    const anomaly = detectMileageDeviation({
      vehicleId: vehicle.id,
      periodLabel: new Date(row.period_start).toISOString().slice(0, 10),
      periodStart: new Date(row.period_start).toISOString(),
      distanceKm: num(row.distance_km) ?? 0,
      actualMileageKmpl: mileage,
      expectedMileageKmpl: expected,
    });
    if (anomaly) detected.push(anomaly);
  }

  // Device silence. Only raised for vehicles that own hardware, so a truck with
  // no GPS installed is not permanently "disconnected".
  const devices = await sql.query<{ gps_count: number; sensor_count: number }>(
    `select
       (select count(*)::int from gps_devices where vehicle_id = $1 and is_active) as gps_count,
       (select count(*)::int from fuel_sensors where vehicle_id = $1 and is_active) as sensor_count`,
    [vehicle.id],
  );
  const hasGps = (num(devices.rows[0]?.gps_count) ?? 0) > 0;
  const hasSensor = (num(devices.rows[0]?.sensor_count) ?? 0) > 0;

  const lastGps = await sql.query<{ last: string | null }>(
    `select max(recorded_at) as last from gps_readings where vehicle_id = $1`,
    [vehicle.id],
  );
  const lastFuel = await sql.query<{ last: string | null }>(
    `select max(recorded_at) as last from fuel_readings where vehicle_id = $1`,
    [vehicle.id],
  );

  const gpsAnomaly = hasGps
    ? detectDeviceDisconnection({
        vehicleId: vehicle.id,
        deviceType: "gps",
        lastSeenAt: iso(lastGps.rows[0]?.last),
      })
    : null;
  if (gpsAnomaly) detected.push(gpsAnomaly);

  const sensorAnomaly = hasSensor
    ? detectDeviceDisconnection({
        vehicleId: vehicle.id,
        deviceType: "fuel_sensor",
        lastSeenAt: iso(lastFuel.rows[0]?.last),
      })
    : null;
  if (sensorAnomaly) detected.push(sensorAnomaly);

  const inserted = await persistAnomalies(sql, ctx, vehicle.id, detected);

  // Keep the device registry's connectivity flag honest.
  if (hasGps && iso(lastGps.rows[0]?.last)) {
    const gapHours = (Date.now() - new Date(iso(lastGps.rows[0]!.last)!).getTime()) / 3_600_000;
    await sql.query(`update gps_devices set connectivity_status = $2 where vehicle_id = $1`, [
      vehicle.id,
      gapHours > 8 ? "offline" : "online",
    ]);
  }
  if (hasSensor && iso(lastFuel.rows[0]?.last)) {
    const gapHours = (Date.now() - new Date(iso(lastFuel.rows[0]!.last)!).getTime()) / 3_600_000;
    await sql.query(`update fuel_sensors set connectivity_status = $2 where vehicle_id = $1`, [
      vehicle.id,
      gapHours > 8 ? "offline" : "online",
    ]);
  }

  return inserted;
}

export interface PeriodQueryOptions {
  vehicleId?: string;
  periodType: PeriodType;
  limit?: number;
}

export async function listFuelPeriods(
  ctx: AppContext,
  options: PeriodQueryOptions,
): Promise<Array<FuelPeriodRecord & { id: string; computedAt: string }>> {
  return withUserContext(ctx.userId, async (sql) => {
    const params: unknown[] = [ctx.orgId, options.periodType];
    let filter = "";
    if (options.vehicleId) {
      params.push(options.vehicleId);
      filter = ` and r.vehicle_id = $${params.length}`;
    }
    params.push(Math.min(Math.max(options.limit ?? 60, 1), 400));

    const result = await sql.query(
      `select r.*, v.registration_number
       from fuel_consumption_records r
       join vehicles v on v.id = r.vehicle_id
       where r.org_id = $1 and r.period_type = $2${filter}
       order by r.period_start desc, v.registration_number
       limit $${params.length}`,
      params,
    );

    return result.rows.map((row) => ({
      id: String(row.id),
      vehicleId: String(row.vehicle_id),
      registrationNumber: String(row.registration_number),
      periodType: row.period_type as PeriodType,
      periodStart: iso(row.period_start) ?? "",
      periodEnd: iso(row.period_end) ?? "",
      distanceKm: num(row.distance_km) ?? 0,
      expectedLitres: num(row.expected_litres),
      actualLitres: num(row.actual_litres),
      varianceLitres: num(row.variance_litres),
      variancePercent: num(row.variance_percent),
      expectedMileageKmpl: num(row.expected_mileage_kmpl),
      actualMileageKmpl: num(row.actual_mileage_kmpl),
      quality: row.quality as ConsumptionQuality,
      fuelAddedLitres: num(row.fuel_added_litres) ?? 0,
      openingLitres: num(row.opening_litres),
      closingLitres: num(row.closing_litres),
      readingsCount: num(row.readings_count) ?? 0,
      warnings: [],
      computedAt: iso(row.computed_at) ?? "",
    }));
  });
}
