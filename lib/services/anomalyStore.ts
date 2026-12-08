/** Persisting detection results without duplicating alerts. */

import type { SqlClient } from "@/lib/db/connection";
import type { AppContext } from "@/lib/auth/context";
import type { DetectedAnomaly } from "@/lib/domain/anomalies";

export async function persistAnomalies(
  sql: SqlClient,
  ctx: Pick<AppContext, "orgId" | "userId">,
  vehicleId: string,
  detected: DetectedAnomaly[],
): Promise<number> {
  let inserted = 0;

  for (const anomaly of detected) {
    const result = await sql.query<{ id: string }>(
      `insert into anomalies (
         org_id, vehicle_id, occurred_at, category, severity, status,
         observed_value, expected_value, difference, unit, title, message,
         evidence, data_source, dedupe_key)
       values ($1,$2,$3,$4,$5,'open',$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14)
       on conflict (org_id, dedupe_key) do nothing
       returning id`,
      [
        ctx.orgId,
        vehicleId,
        anomaly.occurredAt,
        anomaly.category,
        anomaly.severity,
        anomaly.observedValue,
        anomaly.expectedValue,
        anomaly.difference,
        anomaly.unit,
        anomaly.title,
        anomaly.message,
        JSON.stringify(anomaly.evidence ?? {}),
        (anomaly.evidence?.source as string) ?? "manual",
        anomaly.dedupeKey,
      ],
    );

    if (result.rows.length === 0) continue;
    inserted += 1;

    if (anomaly.severity === "high" || anomaly.severity === "critical") {
      await sql.query(
        `insert into notifications (org_id, user_id, anomaly_id, title, body, severity)
         values ($1,$2,$3,$4,$5,$6)`,
        [ctx.orgId, ctx.userId, result.rows[0].id, anomaly.title, anomaly.message, anomaly.severity],
      );
    }
  }

  return inserted;
}
