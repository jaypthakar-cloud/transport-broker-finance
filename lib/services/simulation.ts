/**
 * Simulated telemetry for vehicles with no hardware (explicitly allowed by the
 * specification, and clearly labelled).
 *
 * Everything written here carries source = 'simulated' and quality =
 * 'estimated'. The UI shows that label, so simulated data can never be mistaken
 * for a real sensor reading.
 */

import { withUserContext } from "@/lib/db/connection";
import { num } from "@/lib/db/map";
import { insertRows } from "@/lib/db/bulk";
import type { AppContext } from "@/lib/auth/context";
import { periodRange } from "@/lib/domain/periods";
import { NotFoundError } from "./errors";

export type SimulationScenario = "honest" | "fuel_theft" | "refuel_mismatch" | "gps_outage";

const CORRIDORS = [
  {
    name: "Ahmedabad → Vadodara",
    from: { lat: 23.0225, lng: 72.5714 },
    to: { lat: 22.3072, lng: 73.1812 },
  },
  {
    name: "Vadodara → Surat",
    from: { lat: 22.3072, lng: 73.1812 },
    to: { lat: 21.1702, lng: 72.8311 },
  },
  {
    name: "Rajkot → Ahmedabad",
    from: { lat: 22.3039, lng: 70.8022 },
    to: { lat: 23.0225, lng: 72.5714 },
  },
];

function hashString(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/** Deterministic pseudo-random in [0,1) so re-running a seed gives the same demo. */
function rng(seed: number): () => number {
  let state = seed || 1;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export interface SimulationResult {
  days: number;
  gpsReadings: number;
  fuelReadings: number;
  trips: number;
  refuels: number;
  scenario: SimulationScenario;
}

/**
 * Writes `days` of simulated operation ending today (India time) for one
 * vehicle: two loaded trips per day, hourly fuel levels, periodic refuelling,
 * and an optional planted anomaly so the detection engine can be demonstrated.
 */
export async function simulateVehicle(
  ctx: AppContext,
  vehicleId: string,
  options: { days?: number; scenario?: SimulationScenario } = {},
): Promise<SimulationResult> {
  const days = Math.min(Math.max(options.days ?? 1, 1), 14);
  const scenario = options.scenario ?? "honest";

  return withUserContext(ctx.userId, async (sql) => {
    const vehicleResult = await sql.query<{
      tank_capacity_litres: number | null;
      expected_mileage_kmpl: number | null;
      assigned_driver_id: string | null;
      odometer_km: number | null;
      registration_number: string;
    }>(
      `select tank_capacity_litres, expected_mileage_kmpl, assigned_driver_id, odometer_km, registration_number
       from vehicles where org_id = $1 and id = $2 and is_active`,
      [ctx.orgId, vehicleId],
    );
    const vehicle = vehicleResult.rows[0];
    if (!vehicle) throw new NotFoundError("Vehicle");

    const capacity = num(vehicle.tank_capacity_litres) ?? 200;
    const mileage = num(vehicle.expected_mileage_kmpl) ?? 4;
    const random = rng(hashString(vehicleId) + days);

    const latest = await sql.query<{ fuel_litres: number | null }>(
      `select fuel_litres from fuel_readings where vehicle_id = $1 order by recorded_at desc limit 1`,
      [vehicleId],
    );
    let level = num(latest.rows[0]?.fuel_litres) ?? capacity * 0.75;
    let odometer = num(vehicle.odometer_km) ?? 100_000 + Math.round(random() * 50_000);

    let gpsCount = 0;
    let fuelCount = 0;
    let tripCount = 0;
    let refuelCount = 0;

    for (let dayOffset = days - 1; dayOffset >= 0; dayOffset -= 1) {
      const anchor = new Date(Date.now() - dayOffset * 86_400_000);
      const { start } = periodRange("day", anchor);
      const corridor = CORRIDORS[(hashString(vehicleId) + dayOffset) % CORRIDORS.length];

      // Two loaded round trips per day.
      const legs: Array<{ startMin: number; endMin: number; reverse: boolean }> = [
        { startMin: 8 * 60, endMin: 12 * 60 + 30, reverse: false },
        { startMin: 14 * 60, endMin: 18 * 60 + 30, reverse: true },
      ];

      const gpsRows: unknown[][] = [];
      const fuelRows: unknown[][] = [];
      const tripRows: unknown[][] = [];

      for (const leg of legs) {
        const from = leg.reverse ? corridor.to : corridor.from;
        const to = leg.reverse ? corridor.from : corridor.to;
        const legKm = leg.reverse ? 118 + random() * 12 : 112 + random() * 10;

        const tripStart = new Date(start.getTime() + leg.startMin * 60_000);
        const tripEnd = new Date(start.getTime() + leg.endMin * 60_000);
        tripRows.push([
          ctx.orgId,
          vehicleId,
          vehicle.assigned_driver_id,
          tripStart.toISOString(),
          tripEnd.toISOString(),
          leg.reverse ? corridor.name.split(" → ")[1] : corridor.name.split(" → ")[0],
          leg.reverse ? corridor.name.split(" → ")[0] : corridor.name.split(" → ")[1],
          Math.round(legKm * 10) / 10,
          "completed",
          "simulated",
        ]);
        tripCount += 1;

        // GPS pings every 10 minutes along the corridor.
        const pings = Math.round((leg.endMin - leg.startMin) / 10);
        const outage = scenario === "gps_outage" && dayOffset === 0 && !leg.reverse;
        for (let p = 0; p <= pings; p += 1) {
          if (outage && p > 2) continue; // device stops reporting mid-trip
          const t = p / pings;
          const at = new Date(tripStart.getTime() + (tripEnd.getTime() - tripStart.getTime()) * t);
          gpsRows.push([
            ctx.orgId,
            vehicleId,
            null,
            at.toISOString(),
            Math.round(lerp(from.lat, to.lat, t) * 10_000) / 10_000,
            Math.round(lerp(from.lng, to.lng, t) * 10_000) / 10_000,
            Math.round((legKm / ((leg.endMin - leg.startMin) / 60)) * 10) / 10,
            0,
            Math.round((odometer + legKm * t) * 10) / 10,
            null,
            Math.round((legKm / pings) * 100) / 100,
            "simulated",
            "estimated",
          ]);
          gpsCount += 1;
        }

        // Fuel falls in step with the distance covered.
        const consumed = legKm / mileage;
        const steps = 5;
        for (let s = 1; s <= steps; s += 1) {
          const at = new Date(tripStart.getTime() + ((tripEnd.getTime() - tripStart.getTime()) * s) / steps);
          level = Math.max(0, level - consumed / steps);
          fuelRows.push([
            ctx.orgId,
            vehicleId,
            null,
            at.toISOString(),
            Math.round(level * 10) / 10,
            Math.round((level / capacity) * 10_000) / 100,
            null,
            "simulated",
            "estimated",
            null,
          ]);
          fuelCount += 1;
        }

        odometer += legKm;
      }

      // Refuel at the end of the working day on alternating days. The planted
      // mismatch always lands on the most recent day so it is visible immediately.
      const plantMismatch = scenario === "refuel_mismatch" && dayOffset === 0;
      if (plantMismatch || (hashString(vehicleId) + dayOffset) % 2 === 0) {
        const at = new Date(start.getTime() + 19 * 60 * 60_000 + 5 * 60_000);
        const room = capacity - level;
        const honestLitres = Math.round(room * (0.6 + random() * 0.2));
        const claimed = plantMismatch ? Math.round(honestLitres * 1.22) : honestLitres;
        const measured = Math.min(honestLitres, capacity);

        await sql.query(
          `insert into refuelling_events (
             org_id, vehicle_id, driver_id, occurred_at, location_text, claimed_litres,
             measured_litres, price_per_litre, total_amount, odometer_km, verification_status,
             variance_litres, variance_percent, source, created_by)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'simulated',$14)`,
          [
            ctx.orgId,
            vehicleId,
            vehicle.assigned_driver_id,
            at.toISOString(),
            `${corridor.name.split(" → ")[1]} highway pump`,
            claimed,
            measured,
            92.5,
            Math.round(claimed * 92.5 * 100) / 100,
            Math.round(odometer),
            Math.abs(claimed - measured) > Math.max(measured * 0.05, 2) ? "mismatch" : "verified",
            Math.round((claimed - measured) * 100) / 100,
            measured > 0 ? Math.round(((claimed - measured) / measured) * 10000) / 100 : null,
            ctx.userId,
          ],
        );
        refuelCount += 1;
        level = Math.min(capacity, level + measured);

        fuelRows.push([
          ctx.orgId,
          vehicleId,
          null,
          new Date(at.getTime() + 10 * 60_000).toISOString(),
          Math.round(level * 10) / 10,
          Math.round((level / capacity) * 10_000) / 100,
          null,
          "simulated",
          "estimated",
          "Level after refuelling",
        ]);
        fuelCount += 1;
      }

      // Planted theft: 40 L disappears overnight while the truck is parked.
      if (scenario === "fuel_theft" && dayOffset === 0) {
        const at = new Date(start.getTime() + 22 * 60 * 60_000);
        const parked = corridor.to;
        level = Math.max(0, level - 40);
        fuelRows.push([
          ctx.orgId,
          vehicleId,
          null,
          at.toISOString(),
          Math.round(level * 10) / 10,
          Math.round((level / capacity) * 10_000) / 100,
          null,
          "simulated",
          "estimated",
          null,
        ]);
        fuelCount += 1;
        gpsRows.push([
          ctx.orgId,
          vehicleId,
          null,
          at.toISOString(),
          parked.lat,
          parked.lng,
          0,
          0,
          Math.round(odometer * 10) / 10,
          null,
          0,
          "simulated",
          "estimated",
        ]);
        gpsCount += 1;
      }

      await insertRows(
        sql,
        "trips",
        [
          "org_id",
          "vehicle_id",
          "driver_id",
          "started_at",
          "ended_at",
          "start_location",
          "end_location",
          "distance_km",
          "status",
          "data_source",
        ],
        tripRows,
      );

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
        gpsRows,
        { onConflict: "(vehicle_id, recorded_at)" },
      );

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
          "notes",
        ],
        fuelRows,
        { onConflict: "(vehicle_id, recorded_at, source)" },
      );

      const last = gpsRows[gpsRows.length - 1];
      if (last) {
        await sql.query(
          `update vehicles set last_lat = $3, last_lng = $4, last_location_at = $5,
             last_seen_at = $5, odometer_km = $6, status = 'active'
           where org_id = $1 and id = $2`,
          [ctx.orgId, vehicleId, last[4], last[5], last[3], Math.round(odometer)],
        );
      }
    }

    return {
      days,
      gpsReadings: gpsCount,
      fuelReadings: fuelCount,
      trips: tripCount,
      refuels: refuelCount,
      scenario,
    };
  });
}
