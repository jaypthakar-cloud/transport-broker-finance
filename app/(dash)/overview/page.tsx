import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { getDashboardData } from "@/lib/services/dashboard";
import { Flash } from "@/components/flash";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  QualityBadge,
  SourceBadge,
  Stat,
  Table,
  Td,
  ToneLink,
} from "@/components/ui";
import { FuelTrendChart, VarianceChart } from "@/components/charts";
import {
  formatCurrency,
  formatDateTime,
  formatKmpl,
  formatKm,
  formatLitres,
  formatNumber,
  formatRelative,
  formatSignedLitres,
} from "@/lib/format";
import { recomputeAction } from "../actions";

export const metadata = { title: "Overview · Fleet Fuel Intelligence" };

export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const ctx = await requireContext();
  const params = await searchParams;
  const data = await getDashboardData(ctx, { windowDays: 7 });

  const hasVehicles = data.totals.vehicles > 0;

  return (
    <>
      <PageHeader
        title="Fleet overview"
        subtitle={
          <>
            Last {data.windowDays} days · computed {formatDateTime(data.generatedAt)} IST. Expected fuel
            is distance ÷ the vehicle&apos;s mileage; actual fuel is opening level + refuelled − closing
            level.
          </>
        }
        actions={
          ctx.canWrite ? (
            <form action={recomputeAction}>
              <input type="hidden" name="returnTo" value="/overview" />
              <Button type="submit" variant="secondary">
                Recalculate
              </Button>
            </form>
          ) : null
        }
      />
      <Flash ok={params?.ok} error={params?.error} />

      {!hasVehicles ? (
        <EmptyState
          title="No vehicles yet"
          description="Add your first truck to start recording distance, fuel levels and refuelling. GPS and fuel sensors are optional."
          action={
            <Link href="/vehicles">
              <Button>Add a vehicle</Button>
            </Link>
          }
        />
      ) : null}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Registered vehicles"
          value={formatNumber(data.totals.vehicles)}
          hint={`${data.totals.active} active · ${data.totals.offline} offline`}
        />
        <Stat
          label="Fuel in tanks"
          value={formatLitres(data.fuel.currentLitres, 0)}
          hint={`${data.fuel.vehiclesReportingFuel} of ${data.totals.vehicles} reporting a level`}
        />
        <Stat
          label="Distance travelled"
          value={formatKm(data.fuel.distanceKm)}
          hint={`${formatLitres(data.fuel.actualLitres)} actual vs ${formatLitres(data.fuel.expectedLitres)} expected`}
        />
        <Stat
          label="Fuel variance"
          value={formatSignedLitres(data.fuel.varianceLitres)}
          hint={
            data.fuel.variancePercent === null
              ? "No computable periods yet"
              : `${data.fuel.variancePercent > 0 ? "+" : ""}${data.fuel.variancePercent}% vs expectation`
          }
          tone={data.fuel.varianceLitres > 0 ? "red" : "gray"}
        />
        <Stat
          label="Unresolved alerts"
          value={formatNumber(data.totals.unresolvedAlerts)}
          hint={`${data.totals.criticalAlerts} critical`}
          tone={data.totals.criticalAlerts > 0 ? "red" : "gray"}
        />
        <Stat
          label="Refuelling (7d)"
          value={formatLitres(data.fuel.refuelLitres, 0)}
          hint={`${data.fuel.refuelCount} events · ${formatCurrency(data.fuel.refuelAmount)}`}
        />
        <Stat
          label="Refuel mismatches"
          value={formatNumber(data.fuel.refuelMismatches)}
          hint="Claims that did not match the measured tank"
          tone={data.fuel.refuelMismatches > 0 ? "red" : "gray"}
        />
        <Stat
          label="Maintenance"
          value={formatNumber(data.totals.maintenance)}
          hint="Vehicles marked under maintenance"
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card
          title="Expected vs actual fuel"
          subtitle="Litres per day, summed across active vehicles"
        >
          <FuelTrendChart data={data.trend} />
        </Card>
        <Card
          title="Variance by vehicle"
          subtitle="Positive (red) means more fuel used than the distance justifies"
        >
          <VarianceChart
            data={data.vehicles.map((v) => ({
              label: v.registrationNumber,
              varianceLitres: v.varianceLitres === null ? null : Math.round(v.varianceLitres * 10) / 10,
            }))}
          />
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card
          title="Vehicle performance"
          subtitle={`${data.windowDays}-day totals`}
          className="xl:col-span-2"
        >
          {data.vehicles.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">No vehicles in this fleet yet.</p>
          ) : (
            <Table head={["Vehicle", "Driver", "Distance", "Expected", "Actual", "Variance", "Fuel now", "Data"]}>
              {data.vehicles.map((vehicle) => (
                <tr key={vehicle.id}>
                  <Td>
                    <Link href={`/vehicles/${vehicle.id}`} className="font-medium text-slate-900 hover:text-blue-700">
                      {vehicle.registrationNumber}
                    </Link>
                    <div className="text-xs text-slate-500">{formatKmpl(vehicle.expectedMileageKmpl)}</div>
                  </Td>
                  <Td>
                    <span className="text-xs text-slate-600">{vehicle.driverName ?? "Unassigned"}</span>
                  </Td>
                  <Td className="tabular">{formatKm(vehicle.distanceKm)}</Td>
                  <Td className="tabular">{formatLitres(vehicle.expectedLitres)}</Td>
                  <Td className="tabular">{formatLitres(vehicle.actualLitres)}</Td>
                  <Td className="tabular">
                    <span
                      className={
                        vehicle.varianceLitres && vehicle.varianceLitres > 0
                          ? "font-medium text-red-600"
                          : vehicle.varianceLitres && vehicle.varianceLitres < 0
                            ? "font-medium text-emerald-700"
                            : ""
                      }
                    >
                      {formatSignedLitres(vehicle.varianceLitres)}
                    </span>
                  </Td>
                  <Td>
                    <div className="tabular text-xs">
                      {vehicle.currentFuelLitres === null
                        ? "No reading"
                        : `${formatNumber(vehicle.currentFuelLitres, 1)} L`}
                    </div>
                    <div className="text-[11px] text-slate-500">{formatRelative(vehicle.currentFuelAt)}</div>
                  </Td>
                  <Td>
                    <div className="flex flex-col items-start gap-1">
                      <SourceBadge source={vehicle.currentFuelSource} />
                      <QualityBadge quality={vehicle.quality} />
                    </div>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>

        <Card
          title="Unresolved fuel alerts"
          subtitle="Investigate before concluding anything about a driver"
          action={<ToneLink href="/alerts">View all</ToneLink>}
        >
          {data.unresolvedAlerts.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              No unresolved alerts. The detection rules run whenever data is recalculated.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {data.unresolvedAlerts.slice(0, 7).map((alert) => (
                <li key={alert.id} className="py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-slate-800">{alert.title}</p>
                      <p className="text-xs text-slate-500">
                        {alert.registrationNumber} · {alert.categoryLabel} · {formatRelative(alert.occurredAt)}
                      </p>
                    </div>
                    <Badge
                      tone={
                        alert.severity === "critical"
                          ? "red"
                          : alert.severity === "high"
                            ? "amber"
                            : "gray"
                      }
                    >
                      {alert.severity}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
