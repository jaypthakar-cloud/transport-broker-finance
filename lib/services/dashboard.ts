/**
 * Central dashboard data (Module H).
 *
 * Everything here is a database read: no figures are hardcoded and nothing is
 * invented for display. When the fleet has no data yet the numbers are zero and
 * the UI says so.
 */

import { withUserContext } from "@/lib/db/connection";
import { iso, num, str } from "@/lib/db/map";
import type { AppContext } from "@/lib/auth/context";
import type { ConsumptionQuality, DataSource } from "@/lib/domain/types";
import { ANOMALY_CATEGORY_LABELS, type AnomalyCategory } from "@/lib/domain/anomalies";
import type { AnomalySeverity } from "@/lib/domain/types";

export interface DashboardVehicle {
  id: string;
  registrationNumber: string;
  status: string;
  expectedMileageKmpl: number | null;
  tankCapacityLitres: number | null;
  driverName: string | null;
  lastSeenAt: string | null;
  lastLat: number | null;
  lastLng: number | null;
  currentFuelLitres: number | null;
  currentFuelAt: string | null;
  currentFuelSource: DataSource | null;
  distanceKm: number;
  expectedLitres: number | null;
  actualLitres: number | null;
  varianceLitres: number | null;
  openAlerts: number;
  quality: ConsumptionQuality | null;
}

export interface DashboardAlert {
  id: string;
  vehicleId: string;
  registrationNumber: string;
  categoryLabel: string;
  severity: AnomalySeverity;
  title: string;
  occurredAt: string;
  status: string;
}

export interface DashboardTrendPoint {
  date: string;
  label: string;
  expectedLitres: number;
  actualLitres: number;
  distanceKm: number;
}

export interface DashboardData {
  generatedAt: string;
  windowDays: number;
  totals: {
    vehicles: number;
    active: number;
    offline: number;
    maintenance: number;
    unresolvedAlerts: number;
    criticalAlerts: number;
  };
  fuel: {
    currentLitres: number;
    vehiclesReportingFuel: number;
    distanceKm: number;
    expectedLitres: number;
    actualLitres: number;
    varianceLitres: number;
    variancePercent: number | null;
    refuelCount: number;
    refuelLitres: number;
    refuelAmount: number;
    refuelMismatches: number;
  };
  vehicles: DashboardVehicle[];
  trend: DashboardTrendPoint[];
  recentAlerts: DashboardAlert[];
  unresolvedAlerts: DashboardAlert[];
}

const ACTIVE_WINDOW_MINUTES = 15;

export async function getDashboardData(
  ctx: AppContext,
  options: { windowDays?: number } = {},
): Promise<DashboardData> {
  const windowDays = Math.min(Math.max(options.windowDays ?? 7, 1), 90);
  const since = new Date(Date.now() - windowDays * 86_400_000).toISOString();

  return withUserContext(ctx.userId, async (sql) => {
    const vehicleRows = await sql.query(
      `select v.id, v.registration_number, v.status, v.expected_mileage_kmpl, v.tank_capacity_litres,
              v.last_seen_at, v.last_lat, v.last_lng, d.name as driver_name,
              fr.fuel_litres as current_fuel_litres, fr.recorded_at as current_fuel_at, fr.source as current_fuel_source
       from vehicles v
       left join drivers d on d.id = v.assigned_driver_id
       left join lateral (
         select fuel_litres, recorded_at, source from fuel_readings f
         where f.vehicle_id = v.id order by recorded_at desc limit 1
       ) fr on true
       where v.org_id = $1 and v.is_active
       order by v.registration_number`,
      [ctx.orgId],
    );

    const periodRows = await sql.query(
      `select vehicle_id, period_start, distance_km, expected_litres, actual_litres, variance_litres, quality
       from fuel_consumption_records
       where org_id = $1 and period_type = 'day' and period_start >= $2
       order by period_start`,
      [ctx.orgId, since],
    );

    const alertRows = await sql.query(
      `select a.id, a.vehicle_id, a.category, a.severity, a.title, a.status, a.occurred_at,
              v.registration_number
       from anomalies a join vehicles v on v.id = a.vehicle_id
       where a.org_id = $1
       order by case a.severity when 'critical' then 0 when 'high' then 1 when 'medium' then 2 else 3 end,
                a.occurred_at desc
       limit 40`,
      [ctx.orgId],
    );

    const refuelRows = await sql.query(
      `select count(*)::int as count,
              coalesce(sum(claimed_litres), 0) as litres,
              coalesce(sum(total_amount), 0) as amount,
              coalesce(sum(case when verification_status = 'mismatch' then 1 else 0 end), 0)::int as mismatches
       from refuelling_events
       where org_id = $1 and occurred_at >= $2 and verification_status <> 'rejected'`,
      [ctx.orgId, since],
    );

    const alertsByVehicle = new Map<string, number>();
    const recentAlerts: DashboardAlert[] = [];
    const unresolvedAlerts: DashboardAlert[] = [];
    let unresolvedTotal = 0;
    let criticalTotal = 0;

    for (const row of alertRows.rows) {
      const status = String(row.status);
      const category = String(row.category) as AnomalyCategory;
      const alert: DashboardAlert = {
        id: String(row.id),
        vehicleId: String(row.vehicle_id),
        registrationNumber: String(row.registration_number),
        categoryLabel: ANOMALY_CATEGORY_LABELS[category] ?? category,
        severity: String(row.severity) as AnomalySeverity,
        title: String(row.title),
        occurredAt: iso(row.occurred_at) ?? "",
        status,
      };
      if (status !== "resolved" && status !== "dismissed") {
        alertsByVehicle.set(alert.vehicleId, (alertsByVehicle.get(alert.vehicleId) ?? 0) + 1);
        unresolvedTotal += 1;
        if (alert.severity === "critical") criticalTotal += 1;
        if (unresolvedAlerts.length < 10) unresolvedAlerts.push(alert);
      }
      if (recentAlerts.length < 6) recentAlerts.push(alert);
    }

    const perVehicle = new Map<
      string,
      { distance: number; expected: number; actual: number; variance: number; quality: ConsumptionQuality | null }
    >();
    const trendMap = new Map<string, { expected: number; actual: number; distance: number }>();

    for (const row of periodRows.rows) {
      const vehicleId = String(row.vehicle_id);
      const bucket = perVehicle.get(vehicleId) ?? {
        distance: 0,
        expected: 0,
        actual: 0,
        variance: 0,
        quality: null,
      };
      bucket.distance += num(row.distance_km) ?? 0;
      bucket.expected += num(row.expected_litres) ?? 0;
      bucket.actual += num(row.actual_litres) ?? 0;
      bucket.variance += num(row.variance_litres) ?? 0;
      const quality = str(row.quality, "estimated") as ConsumptionQuality;
      if (!bucket.quality || quality === "verified") bucket.quality = quality;
      perVehicle.set(vehicleId, bucket);

      const periodStart = iso(row.period_start);
      if (periodStart) {
        const date = periodStart.slice(0, 10);
        const point = trendMap.get(date) ?? { expected: 0, actual: 0, distance: 0 };
        point.expected += num(row.expected_litres) ?? 0;
        point.actual += num(row.actual_litres) ?? 0;
        point.distance += num(row.distance_km) ?? 0;
        trendMap.set(date, point);
      }
    }

    const vehicles: DashboardVehicle[] = vehicleRows.rows.map((row) => {
      const id = String(row.id);
      const stats = perVehicle.get(id);
      return {
        id,
        registrationNumber: String(row.registration_number),
        status: String(row.status),
        expectedMileageKmpl: num(row.expected_mileage_kmpl),
        tankCapacityLitres: num(row.tank_capacity_litres),
        driverName: (row.driver_name as string | null) ?? null,
        lastSeenAt: iso(row.last_seen_at),
        lastLat: num(row.last_lat),
        lastLng: num(row.last_lng),
        currentFuelLitres: num(row.current_fuel_litres),
        currentFuelAt: iso(row.current_fuel_at),
        currentFuelSource: (row.current_fuel_source as DataSource | null) ?? null,
        distanceKm: stats?.distance ?? 0,
        expectedLitres: stats && stats.expected > 0 ? stats.expected : null,
        actualLitres: stats && stats.actual > 0 ? stats.actual : null,
        varianceLitres: stats && stats.actual > 0 ? stats.variance : null,
        openAlerts: alertsByVehicle.get(id) ?? 0,
        quality: stats?.quality ?? null,
      };
    });

    const now = Date.now();
    const active = vehicles.filter((v) => {
      if (v.status === "maintenance") return false;
      if (!v.lastSeenAt) return false;
      return now - new Date(v.lastSeenAt).getTime() <= ACTIVE_WINDOW_MINUTES * 60_000;
    }).length;
    const maintenance = vehicles.filter((v) => v.status === "maintenance").length;

    const totalExpected = vehicles.reduce((sum, v) => sum + (v.expectedLitres ?? 0), 0);
    const totalActual = vehicles.reduce((sum, v) => sum + (v.actualLitres ?? 0), 0);
    const totalDistance = vehicles.reduce((sum, v) => sum + v.distanceKm, 0);
    const totalFuelNow = vehicles.reduce((sum, v) => sum + (v.currentFuelLitres ?? 0), 0);
    const reporting = vehicles.filter((v) => v.currentFuelLitres !== null).length;
    const variance = Math.round((totalActual - totalExpected) * 100) / 100;

    const refuel = refuelRows.rows[0];

    const trend: DashboardTrendPoint[] = [...trendMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, point]) => ({
        date,
        label: new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", {
          day: "2-digit",
          month: "short",
          timeZone: "UTC",
        }),
        expectedLitres: Math.round(point.expected * 10) / 10,
        actualLitres: Math.round(point.actual * 10) / 10,
        distanceKm: Math.round(point.distance * 10) / 10,
      }));

    return {
      generatedAt: new Date().toISOString(),
      windowDays,
      totals: {
        vehicles: vehicles.length,
        active,
        offline: vehicles.length - active - maintenance,
        maintenance,
        unresolvedAlerts: unresolvedTotal,
        criticalAlerts: criticalTotal,
      },
      fuel: {
        currentLitres: Math.round(totalFuelNow * 10) / 10,
        vehiclesReportingFuel: reporting,
        distanceKm: Math.round(totalDistance * 10) / 10,
        expectedLitres: Math.round(totalExpected * 10) / 10,
        actualLitres: Math.round(totalActual * 10) / 10,
        varianceLitres: variance,
        variancePercent: totalExpected > 0 ? Math.round((variance / totalExpected) * 1000) / 10 : null,
        refuelCount: num(refuel?.count) ?? 0,
        refuelLitres: Math.round((num(refuel?.litres) ?? 0) * 10) / 10,
        refuelAmount: Math.round((num(refuel?.amount) ?? 0) * 100) / 100,
        refuelMismatches: num(refuel?.mismatches) ?? 0,
      },
      vehicles,
      trend,
      recentAlerts,
      unresolvedAlerts,
    };
  });
}
