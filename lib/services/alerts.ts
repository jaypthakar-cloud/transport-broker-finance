/**
 * Alerts (Module G, investigation workflow).
 *
 * An anomaly is a question, not a verdict. The workflow therefore records who
 * looked at it, what they concluded and when — the audit trail a fleet owner
 * needs before acting against a driver.
 */

import { withUserContext } from "@/lib/db/connection";
import { iso, num } from "@/lib/db/map";
import type { AppContext } from "@/lib/auth/context";
import type { AnomalySeverity } from "@/lib/domain/types";
import { ANOMALY_CATEGORY_LABELS, type AnomalyCategory } from "@/lib/domain/anomalies";
import { NotFoundError } from "./errors";

export type AnomalyStatus = "open" | "acknowledged" | "investigating" | "resolved" | "dismissed";

export interface AlertRow {
  id: string;
  vehicleId: string;
  registrationNumber: string;
  driverName: string | null;
  category: AnomalyCategory;
  categoryLabel: string;
  severity: AnomalySeverity;
  status: AnomalyStatus;
  title: string;
  message: string;
  occurredAt: string;
  detectedAt: string;
  observedValue: number | null;
  expectedValue: number | null;
  difference: number | null;
  unit: string | null;
  resolutionNote: string | null;
}

function mapAlert(row: Record<string, unknown>): AlertRow {
  const category = String(row.category) as AnomalyCategory;
  return {
    id: String(row.id),
    vehicleId: String(row.vehicle_id),
    registrationNumber: String(row.registration_number),
    driverName: (row.driver_name as string | null) ?? null,
    category,
    categoryLabel: ANOMALY_CATEGORY_LABELS[category] ?? category,
    severity: String(row.severity) as AnomalySeverity,
    status: String(row.status) as AnomalyStatus,
    title: String(row.title),
    message: String(row.message),
    occurredAt: iso(row.occurred_at) ?? "",
    detectedAt: iso(row.detected_at) ?? "",
    observedValue: num(row.observed_value),
    expectedValue: num(row.expected_value),
    difference: num(row.difference),
    unit: (row.unit as string | null) ?? null,
    resolutionNote: (row.resolution_note as string | null) ?? null,
  };
}

export async function listAlerts(
  ctx: AppContext,
  options: {
    status?: AnomalyStatus | "unresolved";
    severity?: AnomalySeverity;
    vehicleId?: string;
    limit?: number;
  } = {},
): Promise<AlertRow[]> {
  return withUserContext(ctx.userId, async (sql) => {
    const params: unknown[] = [ctx.orgId];
    const filters: string[] = [];

    if (options.status === "unresolved") {
      filters.push(`a.status in ('open','acknowledged','investigating')`);
    } else if (options.status) {
      params.push(options.status);
      filters.push(`a.status = $${params.length}`);
    }
    if (options.severity) {
      params.push(options.severity);
      filters.push(`a.severity = $${params.length}`);
    }
    if (options.vehicleId) {
      params.push(options.vehicleId);
      filters.push(`a.vehicle_id = $${params.length}`);
    }
    params.push(Math.min(Math.max(options.limit ?? 100, 1), 500));

    const result = await sql.query(
      `select a.*, v.registration_number, d.name as driver_name
       from anomalies a
       join vehicles v on v.id = a.vehicle_id
       left join drivers d on d.id = a.driver_id
       where a.org_id = $1 ${filters.length ? `and ${filters.join(" and ")}` : ""}
       order by case a.severity when 'critical' then 0 when 'high' then 1 when 'medium' then 2 else 3 end,
                a.occurred_at desc
       limit $${params.length}`,
      params,
    );
    return result.rows.map(mapAlert);
  });
}

export async function alertCounts(
  ctx: AppContext,
): Promise<{ unresolved: number; critical: number; high: number; resolvedLast7: number }> {
  return withUserContext(ctx.userId, async (sql) => {
    const unresolved = await sql.query<{ n: number }>(
      `select count(*)::int as n from anomalies
       where org_id = $1 and status in ('open','acknowledged','investigating')`,
      [ctx.orgId],
    );
    const critical = await sql.query<{ n: number }>(
      `select count(*)::int as n from anomalies
       where org_id = $1 and severity = 'critical' and status in ('open','acknowledged','investigating')`,
      [ctx.orgId],
    );
    const high = await sql.query<{ n: number }>(
      `select count(*)::int as n from anomalies
       where org_id = $1 and severity = 'high' and status in ('open','acknowledged','investigating')`,
      [ctx.orgId],
    );
    const resolved = await sql.query<{ n: number }>(
      `select count(*)::int as n from anomalies
       where org_id = $1 and status = 'resolved' and detected_at >= $2`,
      [ctx.orgId, new Date(Date.now() - 7 * 86_400_000).toISOString()],
    );
    return {
      unresolved: num(unresolved.rows[0]?.n) ?? 0,
      critical: num(critical.rows[0]?.n) ?? 0,
      high: num(high.rows[0]?.n) ?? 0,
      resolvedLast7: num(resolved.rows[0]?.n) ?? 0,
    };
  });
}

export async function updateAlertStatus(
  ctx: AppContext,
  alertId: string,
  status: AnomalyStatus,
  note?: string,
): Promise<void> {
  await withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `update anomalies set
         status = $3,
         resolution_note = coalesce($4, resolution_note),
         acknowledged_by = case when $3 <> 'open' then $5 else acknowledged_by end,
         resolved_at = case when $3 in ('resolved','dismissed') then now() else null end
       where org_id = $1 and id = $2
       returning id`,
      [ctx.orgId, alertId, status, note ?? null, ctx.userId],
    );
    if (result.rows.length === 0) throw new NotFoundError("Alert");
    await sql.query(
      `insert into audit_logs (org_id, user_id, action, entity, entity_id, details)
       values ($1,$2,$3,'anomaly',$4,$5::jsonb)`,
      [ctx.orgId, ctx.userId, `anomaly.${status}`, alertId, JSON.stringify({ note })],
    );
  });
}
