import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { listFuelPeriods } from "@/lib/services/intelligence";
import { listFuelReadings } from "@/lib/services/telemetry";
import { listVehicles } from "@/lib/services/vehicles";
import { Flash } from "@/components/flash";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  PageHeader,
  QualityBadge,
  Select,
  SourceBadge,
  Stat,
  Table,
  Td,
} from "@/components/ui";
import { addFuelReadingAction, recomputeAction } from "../actions";
import {
  formatDate,
  formatDateTime,
  formatKm,
  formatKmpl,
  formatLitres,
  formatPercent,
  formatSignedLitres,
  formatNumber,
  toDateTimeLocalInput,
} from "@/lib/format";
import { WORKED_EXAMPLE, computeFuelConsumption } from "@/lib/domain/fuel";
import type { PeriodType } from "@/lib/domain/types";

export const metadata = { title: "Fuel monitoring · Fleet Fuel Intelligence" };

const PERIOD_TABS: Array<{ value: Exclude<PeriodType, "trip">; label: string }> = [
  { value: "day", label: "Daily" },
  { value: "week", label: "Weekly" },
  { value: "month", label: "Monthly" },
];

export default async function FuelPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string; period?: string; vehicle?: string }>;
}) {
  const ctx = await requireContext();
  const params = await searchParams;
  const periodType = (PERIOD_TABS.find((t) => t.value === params?.period)?.value ?? "day") as Exclude<
    PeriodType,
    "trip"
  >;
  const vehicleId = params?.vehicle;

  const [vehicles, periods, readings] = await Promise.all([
    listVehicles(ctx),
    listFuelPeriods(ctx, { periodType, vehicleId, limit: 80 }),
    listFuelReadings(ctx, { vehicleId, limit: 15 }),
  ]);

  const totals = periods.reduce(
    (acc, period) => ({
      distance: acc.distance + period.distanceKm,
      expected: acc.expected + (period.expectedLitres ?? 0),
      actual: acc.actual + (period.actualLitres ?? 0),
      added: acc.added + period.fuelAddedLitres,
    }),
    { distance: 0, expected: 0, actual: 0, added: 0 },
  );
  const variance = totals.actual - totals.expected;

  const example = computeFuelConsumption(WORKED_EXAMPLE);

  return (
    <>
      <PageHeader
        title="Fuel monitoring"
        subtitle="This is the core comparison: fuel the distance should have used against fuel the tank levels say was used. Manual and simulated readings are labelled as such — never presented as verified sensor data."
        actions={
          ctx.canWrite ? (
            <form action={recomputeAction}>
              <input type="hidden" name="returnTo" value={`/fuel?period=${periodType}`} />
              {vehicleId ? <input type="hidden" name="vehicleId" value={vehicleId} /> : null}
              <Button variant="secondary" type="submit">
                Recalculate
              </Button>
            </form>
          ) : null
        }
      />
      <Flash ok={params?.ok} error={params?.error} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Distance" value={formatKm(totals.distance)} hint={`${periods.length} ${periodType} periods`} />
        <Stat label="Expected fuel" value={formatLitres(totals.expected, 0)} hint="Distance ÷ expected mileage" />
        <Stat label="Actual fuel" value={formatLitres(totals.actual, 0)} hint="Opening + refuelled − closing" />
        <Stat
          label="Difference"
          value={formatSignedLitres(variance, 0)}
          hint={totals.expected > 0 ? `${formatPercent((variance / totals.expected) * 100)} vs expectation` : "Not enough data"}
          tone={variance > 0 ? "red" : "gray"}
        />
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        {PERIOD_TABS.map((tab) => (
          <Link
            key={tab.value}
            href={`/fuel?period=${tab.value}${vehicleId ? `&vehicle=${vehicleId}` : ""}`}
            className={`rounded-full px-3 py-1.5 text-xs font-medium ${
              periodType === tab.value
                ? "bg-blue-600 text-white"
                : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
            }`}
          >
            {tab.label}
          </Link>
        ))}
        <span className="mx-2 h-4 w-px bg-slate-200" />
        <Link
          href={`/fuel?period=${periodType}`}
          className={`rounded-full px-3 py-1.5 text-xs font-medium ${
            !vehicleId ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"
          }`}
        >
          All vehicles
        </Link>
        {vehicles.map((vehicle) => (
          <Link
            key={vehicle.id}
            href={`/fuel?period=${periodType}&vehicle=${vehicle.id}`}
            className={`rounded-full px-3 py-1.5 text-xs font-medium ${
              vehicleId === vehicle.id
                ? "bg-slate-900 text-white"
                : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50"
            }`}
          >
            {vehicle.registrationNumber}
          </Link>
        ))}
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card
          title={`${PERIOD_TABS.find((t) => t.value === periodType)?.label} fuel records`}
          subtitle="Every row is a stored calculation with its data quality"
          className="xl:col-span-2"
          padded={false}
        >
          <div className="p-4 sm:p-5">
            {periods.length === 0 ? (
              <EmptyState
                title="No computed records yet"
                description="Record fuel readings and distance, or generate simulated telemetry, then press Recalculate."
              />
            ) : (
              <Table head={["Period", "Vehicle", "Distance", "Expected", "Actual", "Added", "Variance", "Mileage", "Quality"]}>
                {periods.slice(0, 40).map((period) => (
                  <tr key={period.id}>
                    <Td className="whitespace-nowrap text-xs">{formatDate(period.periodStart)}</Td>
                    <Td>
                      <Link href={`/vehicles/${period.vehicleId}`} className="text-xs font-medium text-slate-800 hover:text-blue-700">
                        {period.registrationNumber}
                      </Link>
                    </Td>
                    <Td className="tabular">{formatKm(period.distanceKm)}</Td>
                    <Td className="tabular">{formatLitres(period.expectedLitres)}</Td>
                    <Td className="tabular">{formatLitres(period.actualLitres)}</Td>
                    <Td className="tabular text-xs">{formatLitres(period.fuelAddedLitres)}</Td>
                    <Td className="tabular">
                      <span className={period.varianceLitres && period.varianceLitres > 0 ? "font-medium text-red-600" : ""}>
                        {formatSignedLitres(period.varianceLitres)}
                      </span>
                    </Td>
                    <Td className="tabular text-xs">{formatKmpl(period.actualMileageKmpl)}</Td>
                    <Td>
                      <QualityBadge quality={period.quality} />
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </Card>

        <div className="space-y-4">
          <Card title="How this is calculated" subtitle="The worked example used in our own tests">
            <div className="space-y-2 text-xs text-slate-600">
              <p>
                <span className="font-medium text-slate-800">Expected:</span> {" "}
                {formatKm(WORKED_EXAMPLE.distanceKm)} ÷ {formatKmpl(WORKED_EXAMPLE.expectedMileageKmpl)} ={" "}
                {formatLitres(example.expectedLitres)}
              </p>
              <p>
                <span className="font-medium text-slate-800">Actual:</span> opening {formatLitres(WORKED_EXAMPLE.openingLitres)}{" "}
                + refuelled {formatLitres(WORKED_EXAMPLE.fuelAddedLitres)} − closing{" "}
                {formatLitres(WORKED_EXAMPLE.closingLitres)} = {formatLitres(example.actualLitres)}
              </p>
              <p>
                <span className="font-medium text-slate-800">Difference:</span>{" "}
                <span className="font-semibold text-red-600">{formatSignedLitres(example.varianceLitres)}</span> excess
                consumption ({formatPercent(example.variancePercent)} over expectation)
              </p>
              <p className="rounded-lg bg-amber-50 p-2 text-amber-800">
                Interpretation: {formatLitres(example.varianceLitres)} of diesel was used that the distance does not
                explain. That is a reason to investigate, not proof of theft.
              </p>
            </div>
          </Card>

          {ctx.canWrite ? (
            <Card title="Add a fuel reading" subtitle="Manual entry — labelled manual in every report">
              <form action={addFuelReadingAction} className="space-y-3">
                <input type="hidden" name="returnTo" value={`/fuel?period=${periodType}`} />
                <Field label="Vehicle">
                  <Select name="vehicleId" defaultValue={vehicleId ?? ""} required>
                    <option value="">Select a vehicle</option>
                    {vehicles.map((vehicle) => (
                      <option key={vehicle.id} value={vehicle.id}>
                        {vehicle.registrationNumber}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="When (IST)">
                  <Input name="recordedAt" type="datetime-local" defaultValue={toDateTimeLocalInput()} />
                </Field>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Litres">
                    <Input name="fuelLitres" type="number" step="0.1" min="0" placeholder="180" />
                  </Field>
                  <Field label="or % of tank">
                    <Input name="tankPercentage" type="number" step="1" min="0" max="100" placeholder="60" />
                  </Field>
                </div>
                <Field label="Note">
                  <Input name="notes" placeholder="Dipstick, sensor…" />
                </Field>
                <Button type="submit" className="w-full">
                  Save reading
                </Button>
              </form>
            </Card>
          ) : null}
        </div>
      </div>

      <Card title="Latest fuel readings" subtitle="Raw inputs behind the calculations" className="mt-4">
        {readings.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">No fuel readings recorded yet.</p>
        ) : (
          <Table head={["When", "Fuel", "% tank", "Source", "Quality", "Note"]}>
            {readings.map((reading) => (
              <tr key={reading.id}>
                <Td className="whitespace-nowrap text-xs">{formatDateTime(reading.recordedAt)}</Td>
                <Td className="tabular">{formatLitres(reading.fuelLitres)}</Td>
                <Td className="tabular">
                  {reading.tankPercentage === null ? "—" : `${formatNumber(reading.tankPercentage, 0)}%`}
                </Td>
                <Td>
                  <SourceBadge source={reading.source} />
                </Td>
                <Td>
                  <Badge tone={reading.quality === "good" ? "green" : reading.quality === "estimated" ? "amber" : "gray"}>
                    {reading.quality}
                  </Badge>
                </Td>
                <Td className="text-xs text-slate-500">{reading.notes ?? "—"}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </>
  );
}
