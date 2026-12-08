import Link from "next/link";
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { getVehicle } from "@/lib/services/vehicles";
import { listDrivers } from "@/lib/services/drivers";
import { listFuelReadings, listTrips } from "@/lib/services/telemetry";
import { listAlerts } from "@/lib/services/alerts";
import { listFuelPeriods } from "@/lib/services/intelligence";
import { listDevices } from "@/lib/services/devices";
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
import {
  addFuelReadingAction,
  addTripAction,
  assignDriverAction,
  recomputeAction,
  simulateAction,
  toggleVehicleAction,
  updateVehicleAction,
} from "../../actions";
import {
  formatDate,
  formatDateTime,
  formatKm,
  formatKmpl,
  formatLitres,
  formatNumber,
  formatPercent,
  formatRelative,
  formatSignedLitres,
  toDateTimeLocalInput,
} from "@/lib/format";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function VehicleDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();

  const ctx = await requireContext();
  const query = await searchParams;

  let vehicle;
  try {
    vehicle = await getVehicle(ctx, id);
  } catch {
    notFound();
  }

  const [drivers, readings, trips, alerts, periods, devices] = await Promise.all([
    listDrivers(ctx),
    listFuelReadings(ctx, { vehicleId: id, limit: 12 }),
    listTrips(ctx, { vehicleId: id, days: 14 }),
    listAlerts(ctx, { vehicleId: id, limit: 8 }),
    listFuelPeriods(ctx, { vehicleId: id, periodType: "day", limit: 8 }),
    listDevices(ctx),
  ]);

  const vehicleDevices = devices.filter((d) => d.vehicleId === id);
  const lastPeriod = periods[0];
  const dayTotal = periods.reduce(
    (acc, period) => ({
      distance: acc.distance + period.distanceKm,
      expected: acc.expected + (period.expectedLitres ?? 0),
      actual: acc.actual + (period.actualLitres ?? 0),
    }),
    { distance: 0, expected: 0, actual: 0 },
  );

  return (
    <>
      <PageHeader
        title={vehicle.registrationNumber}
        subtitle={
          <>
            {[vehicle.manufacturer, vehicle.model, vehicle.manufacturingYear].filter(Boolean).join(" · ") ||
              "Make and model not recorded"}{" "}
            · <span className="uppercase">{vehicle.category}</span> · {vehicle.fuelType}
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={vehicle.isActive ? "green" : "gray"}>
              {vehicle.isActive ? vehicle.status : "inactive"}
            </Badge>
            <Link href="/vehicles" className="text-sm font-medium text-blue-600 hover:underline">
              All vehicles
            </Link>
            {ctx.canWrite ? (
              <form action={toggleVehicleAction}>
                <input type="hidden" name="vehicleId" value={vehicle.id} />
                <input type="hidden" name="active" value={vehicle.isActive ? "false" : "true"} />
                <Button variant="secondary" type="submit" className="!py-1.5 text-xs">
                  {vehicle.isActive ? "Deactivate" : "Reactivate"}
                </Button>
              </form>
            ) : null}
          </div>
        }
      />
      <Flash ok={query?.ok} error={query?.error} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Fuel now"
          value={formatLitres(vehicle.currentFuelLitres)}
          hint={`${formatRelative(vehicle.currentFuelAt)}`}
        />
        <Stat
          label="Expected mileage"
          value={formatKmpl(vehicle.expectedMileageKmpl)}
          hint={
            lastPeriod?.actualMileageKmpl
              ? `Measured ${formatKmpl(lastPeriod.actualMileageKmpl)} on ${formatDate(lastPeriod.periodStart)}`
              : "No measured mileage yet"
          }
        />
        <Stat
          label="Distance (8 days)"
          value={formatKm(dayTotal.distance)}
          hint={`${formatLitres(dayTotal.actual)} actual vs ${formatLitres(dayTotal.expected)} expected`}
        />
        <Stat
          label="Variance (8 days)"
          value={formatSignedLitres(dayTotal.actual - dayTotal.expected)}
          hint={
            dayTotal.expected > 0
              ? `${formatPercent(((dayTotal.actual - dayTotal.expected) / dayTotal.expected) * 100)} vs expectation`
              : "Not enough data"
          }
          tone={dayTotal.actual - dayTotal.expected > 0 ? "red" : "gray"}
        />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card title="Vehicle record" subtitle="Tank size and mileage drive every calculation" className="xl:col-span-1">
          <dl className="space-y-2 text-sm">
            {[
              ["Tank capacity", vehicle.tankCapacityLitres ? formatLitres(vehicle.tankCapacityLitres, 0) : "Not set"],
              ["Assigned driver", vehicle.assignedDriverName ?? "Unassigned"],
              ["Last location", vehicle.lastLat !== null ? `${vehicle.lastLat.toFixed(4)}, ${vehicle.lastLng?.toFixed(4)}` : "No GPS data"],
              ["Last ping", formatDateTime(vehicle.lastSeenAt)],
              ["Hardware", `${vehicle.gpsDeviceCount} GPS · ${vehicle.fuelSensorCount} fuel sensor`],
            ].map(([label, value]) => (
              <div key={label} className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2 last:border-0">
                <dt className="text-slate-500">{label}</dt>
                <dd className="text-right font-medium text-slate-800">{value}</dd>
              </div>
            ))}
          </dl>
          {vehicle.notes ? <p className="mt-3 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">{vehicle.notes}</p> : null}

          {ctx.canWrite ? (
            <>
              <details className="mt-4 border-t border-slate-100 pt-3">
                <summary className="cursor-pointer text-sm font-medium text-blue-600">Edit vehicle details</summary>
                <form action={updateVehicleAction} className="mt-3 grid gap-3">
                  <input type="hidden" name="vehicleId" value={vehicle.id} />
                  <Field label="Registration number">
                    <Input name="registrationNumber" defaultValue={vehicle.registrationNumber} required />
                  </Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Manufacturer">
                      <Input name="manufacturer" defaultValue={vehicle.manufacturer ?? ""} />
                    </Field>
                    <Field label="Model">
                      <Input name="model" defaultValue={vehicle.model ?? ""} />
                    </Field>
                    <Field label="Year">
                      <Input
                        name="manufacturingYear"
                        type="number"
                        defaultValue={vehicle.manufacturingYear ?? ""}
                        min={1980}
                        max={new Date().getFullYear() + 1}
                      />
                    </Field>
                    <Field label="Category">
                      <Select name="category" defaultValue={vehicle.category}>
                        <option value="lcv">LCV</option>
                        <option value="mcv">MCV</option>
                        <option value="hcv">HCV</option>
                        <option value="trailer">Trailer</option>
                        <option value="tanker">Tanker</option>
                        <option value="tipper">Tipper</option>
                        <option value="other">Other</option>
                      </Select>
                    </Field>
                    <Field label="Tank (litres)">
                      <Input
                        name="tankCapacityLitres"
                        type="number"
                        step="0.1"
                        defaultValue={vehicle.tankCapacityLitres ?? ""}
                        required
                      />
                    </Field>
                    <Field label="Expected mileage (km/l)">
                      <Input
                        name="expectedMileageKmpl"
                        type="number"
                        step="0.01"
                        defaultValue={vehicle.expectedMileageKmpl ?? ""}
                        required
                      />
                    </Field>
                  </div>
                  <Field label="Assigned driver">
                    <Select name="assignedDriverId" defaultValue={vehicle.assignedDriverId ?? ""}>
                      <option value="">Unassigned</option>
                      {drivers.map((driver) => (
                        <option key={driver.id} value={driver.id}>
                          {driver.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Notes">
                    <Input name="notes" defaultValue={vehicle.notes ?? ""} />
                  </Field>
                  <Button type="submit">Save changes</Button>
                </form>
              </details>

              <details className="mt-3 border-t border-slate-100 pt-3">
                <summary className="cursor-pointer text-sm font-medium text-blue-600">Quick driver assignment</summary>
                <form action={assignDriverAction} className="mt-3 flex items-end gap-2">
                  <input type="hidden" name="vehicleId" value={vehicle.id} />
                  <Field label="Driver" className="flex-1">
                    <Select name="driverId" defaultValue={vehicle.assignedDriverId ?? ""}>
                      <option value="">Unassigned</option>
                      {drivers.map((driver) => (
                        <option key={driver.id} value={driver.id}>
                          {driver.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Button type="submit" variant="secondary">
                    Assign
                  </Button>
                </form>
              </details>
            </>
          ) : null}
        </Card>

        <div className="space-y-4 xl:col-span-2">
          {ctx.canWrite ? (
            <Card
              title="Record data"
              subtitle="Manual readings are labelled as manual; simulated data is labelled simulated. Neither is ever presented as a sensor measurement."
            >
              <div className="grid gap-5 lg:grid-cols-2">
                <form action={addFuelReadingAction} className="space-y-2">
                  <input type="hidden" name="vehicleId" value={vehicle.id} />
                  <input type="hidden" name="returnTo" value={`/vehicles/${vehicle.id}`} />
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Fuel level reading</p>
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
                    <Input name="notes" placeholder="Dipstick check, sensor read…" />
                  </Field>
                  <Button type="submit" variant="secondary">
                    Save fuel reading
                  </Button>
                </form>

                <form action={addTripAction} className="space-y-2">
                  <input type="hidden" name="vehicleId" value={vehicle.id} />
                  <input type="hidden" name="returnTo" value={`/vehicles/${vehicle.id}`} />
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Trip / distance</p>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Start (IST)">
                      <Input name="startedAt" type="datetime-local" defaultValue={toDateTimeLocalInput()} />
                    </Field>
                    <Field label="End (IST)">
                      <Input name="endedAt" type="datetime-local" defaultValue={toDateTimeLocalInput()} />
                    </Field>
                  </div>
                  <Field label="Distance (km)">
                    <Input name="distanceKm" type="number" step="0.1" min="0" required placeholder="215" />
                  </Field>
                  <div className="grid grid-cols-2 gap-2">
                    <Field label="From">
                      <Input name="startLocation" placeholder="Ahmedabad" />
                    </Field>
                    <Field label="To">
                      <Input name="endLocation" placeholder="Surat" />
                    </Field>
                  </div>
                  <Field label="Driver">
                    <Select name="driverId" defaultValue={vehicle.assignedDriverId ?? ""}>
                      <option value="">Unassigned</option>
                      {drivers.map((driver) => (
                        <option key={driver.id} value={driver.id}>
                          {driver.name}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Button type="submit" variant="secondary">
                    Save trip
                  </Button>
                </form>
              </div>

              <div className="mt-5 border-t border-slate-100 pt-4">
                <form action={simulateAction} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="vehicleId" value={vehicle.id} />
                  <input type="hidden" name="returnTo" value={`/vehicles/${vehicle.id}`} />
                  <Field label="Simulate telemetry (no hardware)" className="min-w-[180px]">
                    <Select name="scenario" defaultValue="honest">
                      <option value="honest">Normal operation</option>
                      <option value="fuel_theft">Fuel loss overnight</option>
                      <option value="refuel_mismatch">Refuelling mismatch</option>
                      <option value="gps_outage">GPS outage</option>
                    </Select>
                  </Field>
                  <Field label="Days" className="w-24">
                    <Input name="days" type="number" min={1} max={14} defaultValue={1} />
                  </Field>
                  <Button type="submit" variant="secondary">
                    Generate simulated day
                  </Button>
                  <p className="w-full text-xs text-slate-500">
                    Writes trips, GPS pings and fuel readings tagged <span className="font-medium">simulated</span>,
                    then recalculates consumption and alerts.
                  </p>
                </form>
                <form action={recomputeAction} className="mt-2">
                  <input type="hidden" name="vehicleId" value={vehicle.id} />
                  <input type="hidden" name="returnTo" value={`/vehicles/${vehicle.id}`} />
                  <Button type="submit" variant="ghost" className="!px-2 !py-1 text-xs">
                    Recalculate this vehicle
                  </Button>
                </form>
              </div>
            </Card>
          ) : null}

          <Card title="Daily fuel intelligence" subtitle="Expected from distance ÷ mileage, actual from tank levels">
            {periods.length === 0 ? (
              <EmptyState
                title="No computed periods yet"
                description="Record fuel readings and distance (or generate simulated telemetry), then recalculate."
              />
            ) : (
              <Table head={["Date", "Distance", "Opening", "Added", "Closing", "Expected", "Actual", "Variance", "Quality"]}>
                {periods.map((period) => (
                  <tr key={period.id}>
                    <Td className="whitespace-nowrap text-xs">{formatDate(period.periodStart)}</Td>
                    <Td className="tabular">{formatKm(period.distanceKm)}</Td>
                    <Td className="tabular">{formatLitres(period.openingLitres)}</Td>
                    <Td className="tabular">{formatLitres(period.fuelAddedLitres)}</Td>
                    <Td className="tabular">{formatLitres(period.closingLitres)}</Td>
                    <Td className="tabular">{formatLitres(period.expectedLitres)}</Td>
                    <Td className="tabular">{formatLitres(period.actualLitres)}</Td>
                    <Td className="tabular">
                      <span className={period.varianceLitres && period.varianceLitres > 0 ? "font-medium text-red-600" : ""}>
                        {formatSignedLitres(period.varianceLitres)}
                      </span>
                    </Td>
                    <Td>
                      <QualityBadge quality={period.quality} />
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
        </div>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Recent fuel readings" subtitle="Newest first">
          {readings.length === 0 ? (
            <p className="py-4 text-center text-sm text-slate-500">No fuel readings recorded.</p>
          ) : (
            <Table head={["When", "Fuel", "% tank", "Source", "Quality"]}>
              {readings.map((reading) => (
                <tr key={reading.id}>
                  <Td className="whitespace-nowrap text-xs">{formatDateTime(reading.recordedAt)}</Td>
                  <Td className="tabular">{formatLitres(reading.fuelLitres)}</Td>
                  <Td className="tabular">{reading.tankPercentage === null ? "—" : `${formatNumber(reading.tankPercentage, 0)}%`}</Td>
                  <Td>
                    <SourceBadge source={reading.source} />
                  </Td>
                  <Td>
                    <Badge tone={reading.quality === "good" ? "green" : reading.quality === "estimated" ? "amber" : "gray"}>
                      {reading.quality}
                    </Badge>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>

        <Card title="Recent trips" subtitle="Last 14 days">
          {trips.length === 0 ? (
            <p className="py-4 text-center text-sm text-slate-500">No trips recorded.</p>
          ) : (
            <Table head={["Started", "Route", "Distance", "Driver", "Source"]}>
              {trips.slice(0, 10).map((trip) => (
                <tr key={trip.id}>
                  <Td className="whitespace-nowrap text-xs">{formatDateTime(trip.startedAt)}</Td>
                  <Td className="text-xs">
                    {trip.startLocation ?? "—"} → {trip.endLocation ?? "—"}
                  </Td>
                  <Td className="tabular">{formatKm(trip.distanceKm, 1)}</Td>
                  <Td className="text-xs">{trip.driverName ?? "—"}</Td>
                  <Td>
                    <SourceBadge source={trip.source} />
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Alerts for this vehicle" subtitle={`${alerts.length} shown`}>
          {alerts.length === 0 ? (
            <p className="py-4 text-center text-sm text-slate-500">No alerts recorded for this vehicle.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {alerts.map((alert) => (
                <li key={alert.id} className="py-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-medium text-slate-800">{alert.title}</p>
                      <p className="text-xs text-slate-500">
                        {alert.categoryLabel} · {formatDateTime(alert.occurredAt)} · {alert.status}
                      </p>
                    </div>
                    <Badge tone={alert.severity === "critical" ? "red" : alert.severity === "high" ? "amber" : "gray"}>
                      {alert.severity}
                    </Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Hardware attached" subtitle="Vendor-neutral device registry">
          {vehicleDevices.length === 0 ? (
            <EmptyState
              title="No GPS or fuel sensor linked"
              description="This truck still works: manual readings and trips are enough for fuel intelligence. Register hardware in Settings when it is installed."
              action={
                <Link href="/settings">
                  <Button variant="secondary">Register a device</Button>
                </Link>
              }
            />
          ) : (
            <Table head={["Type", "Provider", "External ID", "Connectivity", "Last contact"]}>
              {vehicleDevices.map((device) => (
                <tr key={device.id}>
                  <Td>
                    <Badge tone={device.kind === "gps" ? "blue" : "green"}>
                      {device.kind === "gps" ? "GPS" : "Fuel sensor"}
                    </Badge>
                  </Td>
                  <Td className="text-xs">{device.provider}</Td>
                  <Td className="font-mono text-xs">{device.externalId}</Td>
                  <Td>
                    <Badge tone={device.connectivity === "online" ? "green" : device.connectivity === "offline" ? "red" : "gray"}>
                      {device.connectivity}
                    </Badge>
                  </Td>
                  <Td className="text-xs">{formatRelative(device.lastCommunicationAt)}</Td>
                </tr>
              ))}
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
