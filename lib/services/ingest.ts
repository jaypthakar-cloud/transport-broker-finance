/**
 * Standard ingestion API used by GPS providers, installed trackers and fuel
 * sensors (Modules C & E).
 *
 * A device authenticates with the bearer token issued when it was registered.
 * Only the token hash is stored, so a database leak does not expose live tokens.
 */

import { withSystemTransaction } from "@/lib/db/connection";
import { num } from "@/lib/db/map";
import { insertRows } from "@/lib/db/bulk";
import { computeTrackDistance } from "@/lib/domain/distance";
import { hashToken } from "./devices";

export interface IngestResult {
  accepted: number;
  duplicates: number;
  rejected: number;
  vehicleId: string | null;
}

export class IngestAuthError extends Error {}

interface DeviceRow {
  id: string;
  org_id: string;
  vehicle_id: string | null;
  external_id: string;
}

export interface GpsReadingInput {
  recordedAt: string;
  lat: number;
  lng: number;
  speedKmh?: number;
  heading?: number;
  odometerKm?: number;
  accuracyM?: number;
}

export async function ingestGps(
  token: string,
  readings: GpsReadingInput[],
): Promise<IngestResult> {
  const tokenHash = hashToken(token);

  return withSystemTransaction(async (sql) => {
    const deviceResult = await sql.query<DeviceRow>(
      `select id, org_id, vehicle_id, external_id from gps_devices
       where api_key_hash = $1 and is_active`,
      [tokenHash],
    );
    const device = deviceResult.rows[0];
    if (!device) throw new IngestAuthError("Unknown or disabled GPS device token.");
    if (!device.vehicle_id) {
      throw new IngestAuthError("This GPS device is not linked to a vehicle yet.");
    }

    const sorted = [...readings].sort(
      (a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime(),
    );

    const previous = await sql.query<{ recorded_at: string; lat: number; lng: number; odometer_km: number | null }>(
      `select recorded_at, lat, lng, odometer_km from gps_readings
       where vehicle_id = $1 order by recorded_at desc limit 1`,
      [device.vehicle_id],
    );

    // Distance is measured against the last stored ping so a route split across
    // two HTTP batches is still counted once.
    let cursor: { lat: number; lng: number; recordedAt: string } | null = previous.rows[0]
      ? {
          lat: Number(previous.rows[0].lat),
          lng: Number(previous.rows[0].lng),
          recordedAt: new Date(previous.rows[0].recorded_at).toISOString(),
        }
      : null;

    const rows: unknown[][] = [];
    let rejected = 0;

    for (const reading of sorted) {
      let deltaKm = 0;
      if (cursor) {
        const segment = computeTrackDistance([
          { lat: cursor.lat, lng: cursor.lng, recordedAt: cursor.recordedAt },
          { lat: reading.lat, lng: reading.lng, recordedAt: reading.recordedAt },
        ]);
        if (segment.rejected.invalid > 0) {
          rejected += 1;
          continue;
        }
        deltaKm = segment.distanceKm;
      }

      rows.push([
        device.org_id,
        device.vehicle_id,
        device.id,
        reading.recordedAt,
        reading.lat,
        reading.lng,
        reading.speedKmh ?? null,
        reading.heading ?? null,
        reading.odometerKm ?? null,
        reading.accuracyM ?? null,
        deltaKm,
        "gps_device",
        "good",
      ]);
      cursor = { lat: reading.lat, lng: reading.lng, recordedAt: reading.recordedAt };
    }

    await insertRows(
      sql,
      "gps_readings",
      [
        "org_id",
        "vehicle_id",
        "device_id",
        "recorded_at",
        "lat",
        "lng",
        "speed_kmh",
        "heading",
        "odometer_km",
        "accuracy_m",
        "distance_delta_km",
        "source",
        "quality",
      ],
      rows,
      { onConflict: "(vehicle_id, recorded_at)" },
    );

    const latest = sorted[sorted.length - 1];
    if (latest) {
      const odometer = latest.odometerKm;
      await sql.query(
        `update vehicles set
           last_lat = $3, last_lng = $4, last_location_at = $5, last_seen_at = $5,
           status = case when status = 'inactive' then status else 'active' end,
           odometer_km = coalesce($6, odometer_km)
         where id = $1 and org_id = $2`,
        [device.vehicle_id, device.org_id, latest.lat, latest.lng, latest.recordedAt, odometer ?? null],
      );
      await sql.query(
        `update gps_devices set last_communication_at = $2, connectivity_status = 'online' where id = $1`,
        [device.id, latest.recordedAt],
      );
      await sql.query(
        `insert into device_health_logs (org_id, vehicle_id, device_type, device_id, status, last_seen_at, details)
         values ($1,$2,'gps',$3,'online',$4,$5::jsonb)`,
        [device.org_id, device.vehicle_id, device.id, latest.recordedAt, JSON.stringify({ readings: rows.length })],
      );
    }

    return {
      accepted: rows.length,
      duplicates: sorted.length - rows.length - rejected,
      rejected,
      vehicleId: device.vehicle_id,
    };
  });
}

export interface FuelReadingIngestInput {
  recordedAt: string;
  fuelLitres?: number;
  tankPercentage?: number;
  temperatureC?: number;
  quality?: "good" | "estimated" | "suspect" | "invalid";
}

export async function ingestFuel(
  token: string,
  readings: FuelReadingIngestInput[],
): Promise<IngestResult> {
  const tokenHash = hashToken(token);

  return withSystemTransaction(async (sql) => {
    const sensorResult = await sql.query<DeviceRow & { calibration: Record<string, unknown> }>(
      `select id, org_id, vehicle_id, external_id, calibration from fuel_sensors
       where api_key_hash = $1 and is_active`,
      [tokenHash],
    );
    const sensor = sensorResult.rows[0];
    if (!sensor) throw new IngestAuthError("Unknown or disabled fuel sensor token.");
    if (!sensor.vehicle_id) {
      throw new IngestAuthError("This fuel sensor is not linked to a vehicle yet.");
    }

    const vehicle = await sql.query<{ tank_capacity_litres: number | null }>(
      `select tank_capacity_litres from vehicles where id = $1`,
      [sensor.vehicle_id],
    );
    const capacity = num(vehicle.rows[0]?.tank_capacity_litres);

    const rows: unknown[][] = [];
    for (const reading of readings) {
      let litres = reading.fuelLitres;
      if (litres === undefined && reading.tankPercentage !== undefined) {
        if (!capacity) continue; // cannot convert without a known tank size
        litres = (reading.tankPercentage / 100) * capacity;
      }
      if (litres === undefined || !Number.isFinite(litres) || litres < 0) continue;

      rows.push([
        sensor.org_id,
        sensor.vehicle_id,
        sensor.id,
        reading.recordedAt,
        Math.round(litres * 100) / 100,
        reading.tankPercentage ?? (capacity ? Math.round((litres / capacity) * 10000) / 100 : null),
        reading.temperatureC ?? null,
        "fuel_sensor",
        reading.quality ?? "good",
      ]);
    }

    await insertRows(
      sql,
      "fuel_readings",
      [
        "org_id",
        "vehicle_id",
        "sensor_id",
        "recorded_at",
        "fuel_litres",
        "tank_percentage",
        "temperature_c",
        "source",
        "quality",
      ],
      rows,
      { onConflict: "(vehicle_id, recorded_at, source)" },
    );

    const latest = [...readings].sort(
      (a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime(),
    )[readings.length - 1];

    if (latest) {
      await sql.query(
        `update fuel_sensors set last_communication_at = $2, connectivity_status = 'online' where id = $1`,
        [sensor.id, latest.recordedAt],
      );
      await sql.query(
        `insert into device_health_logs (org_id, vehicle_id, device_type, device_id, status, last_seen_at, details)
         values ($1,$2,'fuel_sensor',$3,'online',$4,$5::jsonb)`,
        [sensor.org_id, sensor.vehicle_id, sensor.id, latest.recordedAt, JSON.stringify({ readings: rows.length })],
      );
    }

    return {
      accepted: rows.length,
      duplicates: readings.length - rows.length,
      rejected: 0,
      vehicleId: sensor.vehicle_id,
    };
  });
}
