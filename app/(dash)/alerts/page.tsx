import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { alertCounts, listAlerts, type AnomalyStatus } from "@/lib/services/alerts";
import { Flash } from "@/components/flash";
import { Badge, Button, Card, EmptyState, Input, PageHeader, Stat } from "@/components/ui";
import { alertStatusAction } from "../actions";
import { formatDateTime, formatNumber, formatRelative } from "@/lib/format";

export const metadata = { title: "Alerts · Fleet Fuel Intelligence" };

const FILTERS: Array<{ value: string; label: string }> = [
  { value: "unresolved", label: "Unresolved" },
  { value: "open", label: "New" },
  { value: "acknowledged", label: "Acknowledged" },
  { value: "investigating", label: "Investigating" },
  { value: "resolved", label: "Resolved" },
  { value: "all", label: "All" },
];

const SEVERITY_TONE = {
  critical: "red",
  high: "amber",
  medium: "blue",
  low: "gray",
} as const;

export default async function AlertsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string; status?: string }>;
}) {
  const ctx = await requireContext();
  const params = await searchParams;
  const filter = FILTERS.find((f) => f.value === params?.status)?.value ?? "unresolved";

  const [counts, alerts] = await Promise.all([
    alertCounts(ctx),
    listAlerts(ctx, {
      status: filter === "all" ? undefined : (filter as AnomalyStatus | "unresolved"),
      limit: 100,
    }),
  ]);

  return (
    <>
      <PageHeader
        title="Alerts"
        subtitle="Rule-based findings: sudden fuel drops, excess consumption, refuelling mismatches, fuel loss while parked, erratic sensors and device outages. Each one is evidence to check, not a verdict."
      />
      <Flash ok={params?.ok} error={params?.error} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Unresolved" value={formatNumber(counts.unresolved)} hint="Open, acknowledged or investigating" />
        <Stat label="Critical" value={formatNumber(counts.critical)} tone={counts.critical > 0 ? "red" : "gray"} />
        <Stat label="High" value={formatNumber(counts.high)} />
        <Stat label="Resolved (7 days)" value={formatNumber(counts.resolvedLast7)} />
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {FILTERS.map((option) => (
          <Link
            key={option.value}
            href={`/alerts?status=${option.value}`}
            className={`rounded-full px-3 py-1.5 text-xs font-medium ${
              filter === option.value
                ? "bg-blue-600 text-white"
                : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
            }`}
          >
            {option.label}
          </Link>
        ))}
      </div>

      <div className="mt-4 space-y-3">
        {alerts.length === 0 ? (
          <EmptyState
            title="Nothing to show"
            description="No alerts match this filter. Detection runs whenever telemetry is added or you press Recalculate."
          />
        ) : (
          alerts.map((alert) => (
            <Card key={alert.id} padded={false}>
              <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={SEVERITY_TONE[alert.severity]}>{alert.severity}</Badge>
                    <Badge tone="gray">{alert.categoryLabel}</Badge>
                    <Badge tone={alert.status === "resolved" ? "green" : alert.status === "dismissed" ? "gray" : "amber"}>
                      {alert.status}
                    </Badge>
                    <span className="text-xs font-medium text-slate-700">{alert.registrationNumber}</span>
                  </div>
                  <p className="mt-2 text-sm font-semibold text-slate-900">{alert.title}</p>
                  <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-600">{alert.message}</p>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                    <span>Occurred {formatDateTime(alert.occurredAt)}</span>
                    <span>Detected {formatRelative(alert.detectedAt)}</span>
                    {alert.observedValue !== null ? (
                      <span>
                        Observed {alert.observedValue} {alert.unit ?? ""}
                      </span>
                    ) : null}
                    {alert.expectedValue !== null ? (
                      <span>
                        Expected {alert.expectedValue} {alert.unit ?? ""}
                      </span>
                    ) : null}
                    {alert.difference !== null ? (
                      <span>
                        Difference {alert.difference} {alert.unit ?? ""}
                      </span>
                    ) : null}
                    {alert.driverName ? <span>Driver {alert.driverName}</span> : null}
                  </div>
                  {alert.resolutionNote ? (
                    <p className="mt-2 rounded bg-slate-50 p-2 text-[11px] text-slate-600">
                      Resolution note: {alert.resolutionNote}
                    </p>
                  ) : null}
                </div>

                {ctx.canWrite ? (
                  <div className="flex w-full shrink-0 flex-col gap-2 sm:w-64">
                    {alert.status === "open" ? (
                      <form action={alertStatusAction} className="flex gap-1">
                        <input type="hidden" name="alertId" value={alert.id} />
                        <input type="hidden" name="status" value="acknowledged" />
                        <Button variant="secondary" type="submit" className="w-full !py-1.5 text-xs">
                          Acknowledge
                        </Button>
                      </form>
                    ) : null}
                    {alert.status !== "resolved" && alert.status !== "dismissed" ? (
                      <form action={alertStatusAction} className="space-y-1">
                        <input type="hidden" name="alertId" value={alert.id} />
                        <input type="hidden" name="status" value="resolved" />
                        <Input name="note" placeholder="What did you find?" className="!py-1.5 !text-xs" />
                        <div className="flex gap-1">
                          <Button type="submit" className="flex-1 !py-1.5 text-xs">
                            Resolve
                          </Button>
                        </div>
                      </form>
                    ) : null}
                    {alert.status !== "resolved" && alert.status !== "dismissed" ? (
                      <form action={alertStatusAction}>
                        <input type="hidden" name="alertId" value={alert.id} />
                        <input type="hidden" name="status" value="dismissed" />
                        <Button variant="ghost" type="submit" className="w-full !py-1.5 text-xs">
                          Dismiss (sensor fault, false positive)
                        </Button>
                      </form>
                    ) : null}
                    <Link href={`/vehicles/${alert.vehicleId}`} className="text-center text-xs font-medium text-blue-600 hover:underline">
                      Open vehicle
                    </Link>
                  </div>
                ) : null}
              </div>
            </Card>
          ))
        )}
      </div>

      <p className="mt-4 text-xs leading-relaxed text-slate-500">
        Detection rules consider sensor failures and data gaps before raising anything. A single abnormal
        reading never establishes misconduct; it starts an investigation with a recorded resolution.
      </p>
    </>
  );
}
