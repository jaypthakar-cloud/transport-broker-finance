import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { listVehicles } from "@/lib/services/vehicles";
import { listDrivers } from "@/lib/services/drivers";
import { Flash } from "@/components/flash";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  SourceBadge,
  Table,
  Td,
} from "@/components/ui";
import { createVehicleAction, toggleVehicleAction } from "../actions";
import { formatKmpl, formatLitres, formatNumber, formatRelative } from "@/lib/format";

export const metadata = { title: "Vehicles · Fleet Fuel Intelligence" };

const CATEGORY_LABELS: Record<string, string> = {
  lcv: "LCV",
  mcv: "MCV",
  hcv: "HCV",
  trailer: "Trailer",
  tanker: "Tanker",
  tipper: "Tipper",
  other: "Other",
};

export default async function VehiclesPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string; inactive?: string }>;
}) {
  const ctx = await requireContext();
  const params = await searchParams;
  const includeInactive = params?.inactive === "1";
  const [vehicles, drivers] = await Promise.all([
    listVehicles(ctx, { includeInactive }),
    listDrivers(ctx),
  ]);

  return (
    <>
      <PageHeader
        title="Vehicles"
        subtitle="Every truck records its own tank capacity, expected mileage and hardware. GPS and fuel sensors are optional — manual and simulated readings work without them."
        actions={
          <Link
            href={includeInactive ? "/vehicles" : "/vehicles?inactive=1"}
            className="text-sm font-medium text-blue-600 hover:underline"
          >
            {includeInactive ? "Hide inactive vehicles" : "Show inactive vehicles"}
          </Link>
        }
      />
      <Flash ok={params?.ok} error={params?.error} />

      {ctx.canWrite ? (
        <Card className="mb-4" padded={false}>
          <details className="group">
            <summary className="flex cursor-pointer items-center justify-between px-4 py-3 text-sm font-semibold text-slate-900 sm:px-5">
              Add a vehicle
              <span className="text-xs font-normal text-slate-500 group-open:hidden">
                Truck details, tank size and mileage
              </span>
            </summary>
            <form action={createVehicleAction} className="grid gap-3 border-t border-slate-100 px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-4">
              <Field label="Registration number">
                <Input name="registrationNumber" required placeholder="GJ-01-AB-1234" />
              </Field>
              <Field label="Manufacturer">
                <Input name="manufacturer" placeholder="Tata" />
              </Field>
              <Field label="Model">
                <Input name="model" placeholder="LPT 1613" />
              </Field>
              <Field label="Manufacturing year">
                <Input name="manufacturingYear" type="number" min={1980} max={new Date().getFullYear() + 1} placeholder="2014" />
              </Field>
              <Field label="Category">
                <Select name="category" defaultValue="hcv">
                  {Object.entries(CATEGORY_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Fuel type">
                <Select name="fuelType" defaultValue="diesel">
                  <option value="diesel">Diesel</option>
                  <option value="petrol">Petrol</option>
                  <option value="cng">CNG</option>
                  <option value="lpg">LPG</option>
                  <option value="electric">Electric</option>
                  <option value="other">Other</option>
                </Select>
              </Field>
              <Field label="Tank capacity (litres)" hint="Used to sanity-check readings.">
                <Input name="tankCapacityLitres" type="number" step="0.1" min="1" required placeholder="300" />
              </Field>
              <Field label="Expected mileage (km/l)" hint="The number diesel is judged against.">
                <Input name="expectedMileageKmpl" type="number" step="0.01" min="0.1" required placeholder="4.2" />
              </Field>
              <Field label="Assigned driver">
                <Select name="assignedDriverId" defaultValue="">
                  <option value="">Unassigned</option>
                  {drivers.map((driver) => (
                    <option key={driver.id} value={driver.id}>
                      {driver.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Notes" className="sm:col-span-2 lg:col-span-4">
                <Input name="notes" placeholder="Body type, route, ownership notes…" />
              </Field>
              <div className="sm:col-span-2 lg:col-span-4">
                <Button type="submit">Add vehicle</Button>
              </div>
            </form>
          </details>
        </Card>
      ) : null}

      {vehicles.length === 0 ? (
        <EmptyState
          title="No vehicles yet"
          description="Add your first truck above. You can record fuel by hand on day one and connect GPS or a fuel sensor later."
        />
      ) : (
        <Card padded={false}>
          <div className="p-4 sm:p-5">
            <Table
              head={[
                "Vehicle",
                "Mileage / tank",
                "Driver",
                "Fuel now",
                "Last ping",
                "Hardware",
                "Status",
                "",
              ]}
            >
              {vehicles.map((vehicle) => (
                <tr key={vehicle.id} className={vehicle.isActive ? "" : "opacity-60"}>
                  <Td>
                    <Link
                      href={`/vehicles/${vehicle.id}`}
                      className="font-medium text-slate-900 hover:text-blue-700"
                    >
                      {vehicle.registrationNumber}
                    </Link>
                    <div className="text-xs text-slate-500">
                      {[vehicle.manufacturer, vehicle.model, vehicle.manufacturingYear]
                        .filter(Boolean)
                        .join(" · ") || "No make/model recorded"}
                    </div>
                  </Td>
                  <Td>
                    <div className="tabular text-xs">{formatKmpl(vehicle.expectedMileageKmpl)}</div>
                    <div className="tabular text-xs text-slate-500">
                      {vehicle.tankCapacityLitres === null
                        ? "Tank unknown"
                        : `${formatNumber(vehicle.tankCapacityLitres, 0)} L tank`}
                    </div>
                  </Td>
                  <Td>
                    <span className="text-xs text-slate-700">
                      {vehicle.assignedDriverName ?? "Unassigned"}
                    </span>
                  </Td>
                  <Td>
                    <div className="tabular text-xs">{formatLitres(vehicle.currentFuelLitres)}</div>
                    <SourceBadge source={vehicle.currentFuelSource} />
                  </Td>
                  <Td>
                    <div className="text-xs text-slate-600">{formatRelative(vehicle.lastSeenAt)}</div>
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1">
                      {vehicle.gpsDeviceCount === 0 ? <Badge tone="gray">No GPS</Badge> : <Badge tone="blue">GPS ×{vehicle.gpsDeviceCount}</Badge>}
                      {vehicle.fuelSensorCount === 0 ? <Badge tone="gray">No sensor</Badge> : <Badge tone="green">Sensor ×{vehicle.fuelSensorCount}</Badge>}
                    </div>
                  </Td>
                  <Td>
                    <Badge
                      tone={
                        !vehicle.isActive
                          ? "gray"
                          : vehicle.status === "active"
                            ? "green"
                            : vehicle.status === "maintenance"
                              ? "amber"
                              : "gray"
                      }
                    >
                      {vehicle.isActive ? vehicle.status : "inactive"}
                    </Badge>
                  </Td>
                  <Td>
                    <div className="flex items-center justify-end gap-2">
                      <Link href={`/vehicles/${vehicle.id}`} className="text-xs font-medium text-blue-600 hover:underline">
                        Open
                      </Link>
                      {ctx.canWrite ? (
                        <form action={toggleVehicleAction}>
                          <input type="hidden" name="vehicleId" value={vehicle.id} />
                          <input type="hidden" name="active" value={vehicle.isActive ? "false" : "true"} />
                          <Button variant="ghost" type="submit" className="!px-2 !py-1 text-xs">
                            {vehicle.isActive ? "Deactivate" : "Reactivate"}
                          </Button>
                        </form>
                      ) : null}
                    </div>
                  </Td>
                </tr>
              ))}
            </Table>
          </div>
          <p className="border-t border-slate-100 px-4 py-2.5 text-xs text-slate-500 sm:px-5">
            {CATEGORY_LABELS[vehicles[0]?.category ?? "hcv"] ?? ""} and other categories are supported;
            a vehicle without hardware still records distance through manual trips or odometer entries.
          </p>
        </Card>
      )}
    </>
  );
}
