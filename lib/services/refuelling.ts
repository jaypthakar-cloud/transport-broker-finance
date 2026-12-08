/**
 * Refuelling management (Module F) and its verification trail.
 *
 * The litres on the receipt are compared with the measured rise in tank level.
 * The measurement comes from whichever fuel readings exist — sensor, manual or
 * simulated — and the event records that source so nobody mistakes an estimate
 * for a verified pump delivery.
 */

import { withUserContext } from "@/lib/db/connection";
import { iso, num } from "@/lib/db/map";
import type { AppContext } from "@/lib/auth/context";
import { verifyRefuel, type RefuelStatus } from "@/lib/domain/refuel";
import { anomalyFromRefuel } from "@/lib/domain/anomalies";
import { NotFoundError, UserFacingError } from "./errors";
import { persistAnomalies } from "./anomalyStore";

export interface RefuelRow {
  id: string;
  vehicleId: string;
  registrationNumber: string;
  driverName: string | null;
  occurredAt: string;
  locationText: string | null;
  claimedLitres: number;
  measuredLitres: number | null;
  varianceLitres: number | null;
  variancePercent: number | null;
  pricePerLitre: number | null;
  totalAmount: number | null;
  verificationStatus: RefuelStatus;
  source: string;
  receiptUrl: string | null;
  notes: string | null;
}

const REFUEL_SELECT = `
  select r.*, v.registration_number, d.name as driver_name
  from refuelling_events r
  join vehicles v on v.id = r.vehicle_id
  left join drivers d on d.id = r.driver_id
`;

function mapRefuel(row: Record<string, unknown>): RefuelRow {
  return {
    id: String(row.id),
    vehicleId: String(row.vehicle_id),
    registrationNumber: String(row.registration_number),
    driverName: (row.driver_name as string | null) ?? null,
    occurredAt: iso(row.occurred_at) ?? new Date(0).toISOString(),
    locationText: (row.location_text as string | null) ?? null,
    claimedLitres: num(row.claimed_litres) ?? 0,
    measuredLitres: num(row.measured_litres),
    varianceLitres: num(row.variance_litres),
    variancePercent: num(row.variance_percent),
    pricePerLitre: num(row.price_per_litre),
    totalAmount: num(row.total_amount),
    verificationStatus: String(row.verification_status) as RefuelStatus,
    source: String(row.source),
    receiptUrl: (row.receipt_url as string | null) ?? null,
    notes: (row.notes as string | null) ?? null,
  };
}

export async function listRefuels(
  ctx: AppContext,
  options: { vehicleId?: string; limit?: number } = {},
): Promise<RefuelRow[]> {
  return withUserContext(ctx.userId, async (sql) => {
    const params: unknown[] = [ctx.orgId];
    let filter = "";
    if (options.vehicleId) {
      params.push(options.vehicleId);
      filter = ` and r.vehicle_id = $${params.length}`;
    }
    params.push(Math.min(Math.max(options.limit ?? 50, 1), 500));
    const result = await sql.query(
      `${REFUEL_SELECT} where r.org_id = $1${filter}
       order by r.occurred_at desc limit $${params.length}`,
      params,
    );
    return result.rows.map(mapRefuel);
  });
}

export interface RefuelInput {
  vehicleId: string;
  driverId?: string;
  occurredAt: Date;
  locationText?: string;
  claimedLitres: number;
  pricePerLitre?: number;
  odometerKm?: number;
  receiptUrl?: string;
  notes?: string;
}

/**
 * Measures the actual tank increase around a refuelling and stores the event
 * with a verification outcome.
 */
export async function createRefuel(
  ctx: AppContext,
  input: RefuelInput,
): Promise<{ id: string; status: RefuelStatus; varianceLitres: number | null }> {
  if (input.claimedLitres <= 0) throw new UserFacingError("Enter the litres actually billed.");

  return withUserContext(ctx.userId, async (sql) => {
    const vehicle = await sql.query<{ tank_capacity_litres: number | null }>(
      `select tank_capacity_litres from vehicles where org_id = $1 and id = $2`,
      [ctx.orgId, input.vehicleId],
    );
    if (vehicle.rows.length === 0) throw new NotFoundError("Vehicle");
    const capacity = num(vehicle.rows[0].tank_capacity_litres);

    const at = input.occurredAt.toISOString();

    const before = await sql.query<{ fuel_litres: number | null }>(
      `select fuel_litres from fuel_readings
       where org_id = $1 and vehicle_id = $2 and recorded_at <= $3 and fuel_litres is not null
       order by recorded_at desc limit 1`,
      [ctx.orgId, input.vehicleId, at],
    );
    const after = await sql.query<{ fuel_litres: number | null }>(
      `select fuel_litres from fuel_readings
       where org_id = $1 and vehicle_id = $2
         and recorded_at >= ($3::timestamptz + interval '5 minutes')
         and recorded_at <= ($3::timestamptz + interval '90 minutes')
         and fuel_litres is not null
       order by recorded_at asc limit 1`,
      [ctx.orgId, input.vehicleId, at],
    );

    const beforeLitres = num(before.rows[0]?.fuel_litres);
    const afterLitres = num(after.rows[0]?.fuel_litres);
    const measured =
      beforeLitres !== null && afterLitres !== null && afterLitres > beforeLitres
        ? Math.round((afterLitres - beforeLitres) * 100) / 100
        : null;

    const verification = verifyRefuel({
      claimedLitres: input.claimedLitres,
      measuredDeltaLitres: measured,
      tankCapacityLitres: capacity,
      pricePerLitre: input.pricePerLitre ?? null,
      tankLevelBeforeLitres: beforeLitres,
    });

    const result = await sql.query<{ id: string }>(
      `insert into refuelling_events (
         org_id, vehicle_id, driver_id, occurred_at, location_text, claimed_litres, measured_litres,
         price_per_litre, total_amount, odometer_km, receipt_url, verification_status,
         variance_litres, variance_percent, notes, source, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'manual',$16)
       returning id`,
      [
        ctx.orgId,
        input.vehicleId,
        input.driverId ?? null,
        at,
        input.locationText ?? null,
        input.claimedLitres,
        measured,
        input.pricePerLitre ?? null,
        verification.totalAmount,
        input.odometerKm ?? null,
        input.receiptUrl ?? null,
        verification.status,
        verification.varianceLitres,
        verification.variancePercent,
        input.notes ?? null,
        ctx.userId,
      ],
    );

    const id = result.rows[0].id;

    if (verification.status === "mismatch") {
      const anomaly = anomalyFromRefuel({
        vehicleId: input.vehicleId,
        refuelId: id,
        occurredAt: input.occurredAt,
        claimedLitres: input.claimedLitres,
        measuredLitres: measured,
        varianceLitres: verification.varianceLitres,
        severity: verification.severity === "high" ? "high" : "medium",
        flags: verification.flags,
      });
      if (anomaly) await persistAnomalies(sql, ctx, input.vehicleId, [anomaly]);
    }

    await sql.query(
      `insert into audit_logs (org_id, user_id, action, entity, entity_id, details)
       values ($1,$2,'refuel.created','refuelling_event',$3,$4::jsonb)`,
      [
        ctx.orgId,
        ctx.userId,
        id,
        JSON.stringify({
          claimed: input.claimedLitres,
          measured,
          status: verification.status,
          flags: verification.flags,
        }),
      ],
    );

    return { id, status: verification.status, varianceLitres: verification.varianceLitres };
  });
}

/** Owner/manager confirmation after checking the receipt with the pump. */
export async function reviewRefuel(
  ctx: AppContext,
  refuelId: string,
  decision: "verified" | "rejected",
  note?: string,
): Promise<void> {
  await withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `update refuelling_events
       set verification_status = $3, notes = coalesce($4, notes)
       where org_id = $1 and id = $2 returning id`,
      [ctx.orgId, refuelId, decision, note ?? null],
    );
    if (result.rows.length === 0) throw new NotFoundError("Refuelling event");
    await sql.query(
      `insert into audit_logs (org_id, user_id, action, entity, entity_id, details)
       values ($1,$2,$3,'refuelling_event',$4,$5::jsonb)`,
      [ctx.orgId, ctx.userId, `refuel.${decision}`, refuelId, JSON.stringify({ note })],
    );
  });
}

export async function refuelTotals(
  ctx: AppContext,
  days: number,
): Promise<{ count: number; litres: number; amount: number; mismatches: number }> {
  return withUserContext(ctx.userId, async (sql) => {
    const since = new Date(Date.now() - days * 86_400_000).toISOString();
    const result = await sql.query<{ count: number; litres: number; amount: number; mismatches: number }>(
      `select count(*)::int as count,
              coalesce(sum(claimed_litres), 0) as litres,
              coalesce(sum(total_amount), 0) as amount,
              coalesce(sum(case when verification_status = 'mismatch' then 1 else 0 end), 0)::int as mismatches
       from refuelling_events
       where org_id = $1 and occurred_at >= $2 and verification_status <> 'rejected'`,
      [ctx.orgId, since],
    );
    const row = result.rows[0];
    return {
      count: num(row?.count) ?? 0,
      litres: num(row?.litres) ?? 0,
      amount: num(row?.amount) ?? 0,
      mismatches: num(row?.mismatches) ?? 0,
    };
  });
}
