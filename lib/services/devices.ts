/**
 * Hardware registry (Modules C & E).
 *
 * Devices are vendor-neutral: `provider` and `protocol` are free text. A device
 * is registered here, receives a one-time ingestion token, and pushes readings
 * to the standard endpoints. Nothing in the app assumes CAN bus, OBD or a
 * particular GPS vendor.
 */

import { createHash, randomBytes, randomUUID } from "node:crypto";
import { withUserContext } from "@/lib/db/connection";
import { iso } from "@/lib/db/map";
import type { AppContext } from "@/lib/auth/context";
import { NotFoundError } from "./errors";

export interface DeviceSummary {
  id: string;
  kind: "gps" | "fuel_sensor";
  vehicleId: string | null;
  vehicleRegistration: string | null;
  provider: string;
  externalId: string;
  protocol: string;
  isActive: boolean;
  connectivity: string;
  lastCommunicationAt: string | null;
  hasApiKey: boolean;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function newToken(): { token: string; hash: string } {
  const token = `ffi_${randomBytes(24).toString("base64url")}`;
  return { token, hash: hashToken(token) };
}

export async function listDevices(ctx: AppContext): Promise<DeviceSummary[]> {
  return withUserContext(ctx.userId, async (sql) => {
    const gps = await sql.query(
      `select g.*, v.registration_number from gps_devices g
       left join vehicles v on v.id = g.vehicle_id
       where g.org_id = $1 order by g.created_at desc`,
      [ctx.orgId],
    );
    const sensors = await sql.query(
      `select s.*, v.registration_number from fuel_sensors s
       left join vehicles v on v.id = s.vehicle_id
       where s.org_id = $1 order by s.created_at desc`,
      [ctx.orgId],
    );

    const mapRow = (kind: "gps" | "fuel_sensor") => (row: Record<string, unknown>): DeviceSummary => ({
      id: String(row.id),
      kind,
      vehicleId: (row.vehicle_id as string | null) ?? null,
      vehicleRegistration: (row.registration_number as string | null) ?? null,
      provider: String(row.provider ?? row.sensor_type ?? kind),
      externalId: String(row.external_id),
      protocol: String(row.protocol ?? "http_push"),
      isActive: row.is_active !== false,
      connectivity: String(row.connectivity_status ?? "unknown"),
      lastCommunicationAt: iso(row.last_communication_at),
      hasApiKey: Boolean(row.api_key_hash),
    });

    return [...gps.rows.map(mapRow("gps")), ...sensors.rows.map(mapRow("fuel_sensor"))];
  });
}

export interface GpsDeviceInput {
  vehicleId?: string;
  provider: string;
  externalId: string;
  deviceModel?: string;
  protocol?: string;
}

/** Registers a GPS device and returns its ingestion token. The token is shown once. */
export async function createGpsDevice(
  ctx: AppContext,
  input: GpsDeviceInput,
): Promise<{ id: string; token: string }> {
  const { token, hash } = newToken();
  const id = await withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query<{ id: string }>(
      `insert into gps_devices (id, org_id, vehicle_id, provider, external_id, device_model, protocol, api_key_hash)
       values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
      [
        randomUUID(),
        ctx.orgId,
        input.vehicleId ?? null,
        input.provider,
        input.externalId,
        input.deviceModel ?? null,
        input.protocol ?? "http_push",
        hash,
      ],
    );
    return result.rows[0].id;
  });
  return { id, token };
}

export interface FuelSensorInput {
  vehicleId?: string;
  sensorType: string;
  externalId: string;
  protocol?: string;
  tankCapacityLitres?: number;
}

export async function createFuelSensor(
  ctx: AppContext,
  input: FuelSensorInput,
): Promise<{ id: string; token: string }> {
  const { token, hash } = newToken();
  const id = await withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query<{ id: string }>(
      `insert into fuel_sensors (id, org_id, vehicle_id, sensor_type, external_id, protocol, calibration, api_key_hash)
       values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8) returning id`,
      [
        randomUUID(),
        ctx.orgId,
        input.vehicleId ?? null,
        input.sensorType,
        input.externalId,
        input.protocol ?? "http_push",
        JSON.stringify(input.tankCapacityLitres ? { tankCapacityLitres: input.tankCapacityLitres } : {}),
        hash,
      ],
    );
    return result.rows[0].id;
  });
  return { id, token };
}

export async function setDeviceActive(
  ctx: AppContext,
  kind: "gps" | "fuel_sensor",
  deviceId: string,
  active: boolean,
): Promise<void> {
  const table = kind === "gps" ? "gps_devices" : "fuel_sensors";
  await withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `update ${table} set is_active = $3 where org_id = $1 and id = $2 returning id`,
      [ctx.orgId, deviceId, active],
    );
    if (result.rows.length === 0) throw new NotFoundError("Device");
  });
}

/** Device health snapshot used by the Settings page. */
export async function deviceHealth(ctx: AppContext): Promise<
  Array<{ deviceId: string; label: string; status: string; gapHours: number | null }>
> {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `select v.registration_number,
              g.id as gps_id, g.last_communication_at as gps_seen,
              s.id as sensor_id, s.last_communication_at as sensor_seen
       from vehicles v
       left join lateral (select id, last_communication_at from gps_devices where vehicle_id = v.id and is_active order by created_at limit 1) g on true
       left join lateral (select id, last_communication_at from fuel_sensors where vehicle_id = v.id and is_active order by created_at limit 1) s on true
       where v.org_id = $1 and v.is_active
       order by v.registration_number`,
      [ctx.orgId],
    );

    const out: Array<{ deviceId: string; label: string; status: string; gapHours: number | null }> = [];
    for (const row of result.rows) {
      for (const [idKey, seenKey, label] of [
        ["gps_id", "gps_seen", "GPS"],
        ["sensor_id", "sensor_seen", "Fuel sensor"],
      ] as const) {
        const id = row[idKey] as string | null;
        if (!id) continue;
        const seen = iso(row[seenKey]);
        const gapHours = seen ? (Date.now() - new Date(seen).getTime()) / 3_600_000 : null;
        out.push({
          deviceId: id,
          label: `${row.registration_number} · ${label}`,
          status: gapHours === null ? "never reported" : gapHours > 8 ? "offline" : "online",
          gapHours: gapHours === null ? null : Math.round(gapHours * 10) / 10,
        });
      }
    }
    return out;
  });
}
