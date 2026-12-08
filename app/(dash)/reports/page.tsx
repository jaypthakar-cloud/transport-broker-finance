import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { listFuelPeriods } from "@/lib/services/intelligence";
import { listVehicles } from "@/lib/services/vehicles";
import { Flash } from "@/components/flash";
import { Button, Card, EmptyState, PageHeader, QualityBadge, Stat, Table, Td } from "@/components/ui";
import { recomputeAction } from "../actions";
import {
  formatDate,
  formatKm,
  formatKmpl,
  formatLitres,
  formatNumber,
  formatPercent,
  formatSignedLitres,
} from "@/lib/format";

export const metadata = { title: "Reports · Fleet Fuel Intelligence" };

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const ctx = await requireContext();
  const params = await searchParams;

  const [vehicles, weekly, monthly] = await Promise.all([
    listVehicles(ctx),
    listFuelPeriods(ctx, { periodType: "week", limit: 60 }),
    listFuelPeriods(ctx, { periodType: "month", limit: 40 }),
  ]);

  const total = (rows: typeof weekly) =>
    rows.reduce(
      (acc, row) => ({
        distance: acc.distance + row.distanceKm,
        expected: acc.expected + (row.expectedLitres ?? 0),
        actual: acc.actual + (row.actualLitres ?? 0),
        added: acc.added + row.fuelAddedLitres,
        records: acc.records + 1,
      }),
      { distance: 0, expected: 0, actual: 0, added: 0, records: 0 },
    );

  const monthTotals = total(monthly);
  const weekTotals = total(weekly);

  const byVehicle = new Map<string, { registration: string; distance: number; expected: number; actual: number }>();
  for (const row of monthly) {
    const entry = byVehicle.get(row.vehicleId) ?? {
      registration: row.registrationNumber,
      distance: 0,
      expected: 0,
      actual: 0,
    };
    entry.distance += row.distanceKm;
    entry.expected += row.expectedLitres ?? 0;
    entry.actual += row.actualLitres ?? 0;
    byVehicle.set(row.vehicleId, entry);
  }

  return (
    <>
      <PageHeader
        title="Reports"
        subtitle="Weekly and monthly consumption comparisons. Records marked “estimated” use manual or simulated readings; “verified” requires sensor-measured levels at both ends of the period."
        actions={
          ctx.canWrite ? (
            <form action={recomputeAction}>
              <input type="hidden" name="returnTo" value="/reports" />
              <Button type="submit" variant="secondary">
                Recalculate all periods
              </Button>
            </form>
          ) : null
        }
      />
      <Flash ok={params?.ok} error={params?.error} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Vehicle-months" value={formatNumber(monthTotals.records)} hint="Stored monthly records" />
        <Stat label="Distance (months)" value={formatKm(monthTotals.distance)} />
        <Stat label="Expected fuel" value={formatLitres(monthTotals.expected, 0)} />
        <Stat
          label="Variance"
          value={formatSignedLitres(monthTotals.actual - monthTotals.expected, 0)}
          hint={
            monthTotals.expected > 0
              ? `${formatPercent(((monthTotals.actual - monthTotals.expected) / monthTotals.expected) * 100)} vs expectation`
              : "Not enough data"
          }
          tone={monthTotals.actual - monthTotals.expected > 0 ? "red" : "gray"}
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="This week and last weeks" subtitle="ISO weeks starting Monday, Indian time">
          {weekly.length === 0 ? (
            <EmptyState title="No weekly records" description="Add telemetry or press Recalculate." />
          ) : (
            <Table head={["Week of", "Vehicle", "Distance", "Expected", "Actual", "Variance", "Mileage", "Quality"]}>
              {weekly.map((row) => (
                <tr key={row.id}>
                  <Td className="whitespace-nowrap text-xs">{formatDate(row.periodStart)}</Td>
                  <Td className="text-xs">
                    <Link href={`/vehicles/${row.vehicleId}`} className="font-medium text-slate-800 hover:text-blue-700">
                      {row.registrationNumber}
                    </Link>
                  </Td>
                  <Td className="tabular">{formatKm(row.distanceKm)}</Td>
                  <Td className="tabular">{formatLitres(row.expectedLitres, 0)}</Td>
                  <Td className="tabular">{formatLitres(row.actualLitres, 0)}</Td>
                  <Td className="tabular">
                    <span className={row.varianceLitres && row.varianceLitres > 0 ? "font-medium text-red-600" : ""}>
                      {formatSignedLitres(row.varianceLitres, 0)}
                    </span>
                  </Td>
                  <Td className="tabular text-xs">{formatKmpl(row.actualMileageKmpl)}</Td>
                  <Td>
                    <QualityBadge quality={row.quality} />
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>

        <Card title="Monthly totals" subtitle="Rolling 4 months">
          {monthly.length === 0 ? (
            <EmptyState title="No monthly records" description="Add telemetry or press Recalculate." />
          ) : (
            <Table head={["Month", "Vehicle", "Distance", "Expected", "Actual", "Variance", "Quality"]}>
              {monthly.map((row) => (
                <tr key={row.id}>
                  <Td className="whitespace-nowrap text-xs">{formatDate(row.periodStart)}</Td>
                  <Td className="text-xs font-medium text-slate-800">{row.registrationNumber}</Td>
                  <Td className="tabular">{formatKm(row.distanceKm)}</Td>
                  <Td className="tabular">{formatLitres(row.expectedLitres, 0)}</Td>
                  <Td className="tabular">{formatLitres(row.actualLitres, 0)}</Td>
                  <Td className="tabular">
                    <span className={row.varianceLitres && row.varianceLitres > 0 ? "font-medium text-red-600" : ""}>
                      {formatSignedLitres(row.varianceLitres, 0)}
                    </span>
                  </Td>
                  <Td>
                    <QualityBadge quality={row.quality} />
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>

      <Card
        title="Variance by vehicle (monthly records)"
        subtitle={`${vehicles.length} active vehicles · week-to-date variance ${formatSignedLitres(weekTotals.actual - weekTotals.expected, 0)}`}
        className="mt-4"
      >
        {byVehicle.size === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">No monthly data yet.</p>
        ) : (
          <Table head={["Vehicle", "Distance", "Expected", "Actual", "Variance", "Variance %"]}>
            {[...byVehicle.entries()].map(([vehicleId, entry]) => {
              const variance = entry.actual - entry.expected;
              return (
                <tr key={vehicleId}>
                  <Td className="text-xs font-medium text-slate-800">{entry.registration}</Td>
                  <Td className="tabular">{formatKm(entry.distance)}</Td>
                  <Td className="tabular">{formatLitres(entry.expected, 0)}</Td>
                  <Td className="tabular">{formatLitres(entry.actual, 0)}</Td>
                  <Td className="tabular">
                    <span className={variance > 0 ? "font-medium text-red-600" : ""}>
                      {formatSignedLitres(variance, 0)}
                    </span>
                  </Td>
                  <Td className="tabular">
                    {entry.expected > 0 ? formatPercent((variance / entry.expected) * 100) : "—"}
                  </Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>
    </>
  );
}
