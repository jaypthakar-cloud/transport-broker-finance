import { requireContext } from "@/lib/auth/context";
import { listDrivers } from "@/lib/services/drivers";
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
  Select,
  Table,
  Td,
} from "@/components/ui";
import {
  assignDriverToVehicleAction,
  createDriverAction,
  toggleDriverAction,
  updateDriverAction,
} from "../actions";
import { formatKm, formatRelative } from "@/lib/format";

export const metadata = { title: "Drivers · Fleet Fuel Intelligence" };

export default async function DriversPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string; inactive?: string }>;
}) {
  const ctx = await requireContext();
  const params = await searchParams;
  const includeInactive = params?.inactive === "1";

  const [drivers, vehicles] = await Promise.all([
    listDrivers(ctx, { includeInactive }),
    listVehicles(ctx),
  ]);

  return (
    <>
      <PageHeader
        title="Drivers"
        subtitle="Driver profiles, contact numbers and the vehicle they currently hold. Trip history is derived from recorded trips."
        actions={
          <a
            href={includeInactive ? "/drivers" : "/drivers?inactive=1"}
            className="text-sm font-medium text-blue-600 hover:underline"
          >
            {includeInactive ? "Hide inactive drivers" : "Show inactive drivers"}
          </a>
        }
      />
      <Flash ok={params?.ok} error={params?.error} />

      {ctx.canWrite ? (
        <Card className="mb-4" padded={false}>
          <details className="group">
            <summary className="flex cursor-pointer items-center justify-between px-4 py-3 text-sm font-semibold text-slate-900 sm:px-5">
              Add a driver
              <span className="text-xs font-normal text-slate-500 group-open:hidden">
                Name, contact number, licence
              </span>
            </summary>
            <form
              action={createDriverAction}
              className="grid gap-3 border-t border-slate-100 px-4 py-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-4"
            >
              <Field label="Driver name">
                <Input name="name" required placeholder="Ramesh Patel" />
              </Field>
              <Field label="Contact number">
                <Input name="contactNumber" required placeholder="+91 98765 43210" />
              </Field>
              <Field label="Licence number">
                <Input name="licenseNumber" placeholder="GJ0120110001234" />
              </Field>
              <Field label="Notes">
                <Input name="notes" placeholder="Route preference, shift…" />
              </Field>
              <div className="sm:col-span-2 lg:col-span-4">
                <Button type="submit">Add driver</Button>
              </div>
            </form>
          </details>
        </Card>
      ) : null}

      {drivers.length === 0 ? (
        <EmptyState
          title="No drivers yet"
          description="Add drivers so fuel and distance records can be attributed to a person — with the caveat that an anomaly alone is never proof of misconduct."
        />
      ) : (
        <Card padded={false}>
          <div className="p-4 sm:p-5">
            <Table head={["Driver", "Contact", "Vehicle", "Trips", "Distance", "Last trip", "Status", ""]}>
              {drivers.map((driver) => (
                <tr key={driver.id} className={driver.isActive ? "" : "opacity-60"}>
                  <Td>
                    <div className="font-medium text-slate-900">{driver.name}</div>
                    <div className="text-xs text-slate-500">{driver.licenseNumber ?? "No licence recorded"}</div>
                  </Td>
                  <Td className="text-xs">{driver.contactNumber}</Td>
                  <Td>
                    {ctx.canWrite ? (
                      <form action={assignDriverToVehicleAction} className="flex items-center gap-1">
                        <input type="hidden" name="driverId" value={driver.id} />
                        <Select name="vehicleId" defaultValue={driver.vehicleId ?? ""} className="!py-1 !text-xs">
                          <option value="">Unassigned</option>
                          {vehicles.map((vehicle) => (
                            <option key={vehicle.id} value={vehicle.id}>
                              {vehicle.registrationNumber}
                            </option>
                          ))}
                        </Select>
                        <Button variant="ghost" type="submit" className="!px-1.5 !py-1 text-[11px]">
                          Save
                        </Button>
                      </form>
                    ) : (
                      <span className="text-xs">{driver.vehicleRegistration ?? "Unassigned"}</span>
                    )}
                  </Td>
                  <Td className="tabular">{driver.tripsCount}</Td>
                  <Td className="tabular">{formatKm(driver.totalDistanceKm)}</Td>
                  <Td className="text-xs">{formatRelative(driver.lastTripAt)}</Td>
                  <Td>
                    <Badge
                      tone={
                        !driver.isActive
                          ? "gray"
                          : driver.status === "on_trip"
                            ? "blue"
                            : driver.status === "available"
                              ? "green"
                              : "gray"
                      }
                    >
                      {driver.isActive ? driver.status.replace("_", " ") : "inactive"}
                    </Badge>
                  </Td>
                  <Td>
                    <div className="flex items-center justify-end gap-1">
                      {ctx.canWrite ? (
                        <>
                          <details className="relative">
                            <summary className="cursor-pointer list-none text-xs font-medium text-blue-600 hover:underline">
                              Edit
                            </summary>
                            <div className="absolute right-0 z-10 mt-2 w-64 rounded-lg border border-slate-200 bg-white p-3 shadow-lg">
                              <form action={updateDriverAction} className="space-y-2">
                                <input type="hidden" name="driverId" value={driver.id} />
                                <Field label="Name">
                                  <Input name="name" defaultValue={driver.name} required className="!py-1 !text-xs" />
                                </Field>
                                <Field label="Contact">
                                  <Input
                                    name="contactNumber"
                                    defaultValue={driver.contactNumber}
                                    required
                                    className="!py-1 !text-xs"
                                  />
                                </Field>
                                <Field label="Licence">
                                  <Input
                                    name="licenseNumber"
                                    defaultValue={driver.licenseNumber ?? ""}
                                    className="!py-1 !text-xs"
                                  />
                                </Field>
                                <Button type="submit" className="w-full !py-1 text-xs">
                                  Save
                                </Button>
                              </form>
                            </div>
                          </details>
                          <form action={toggleDriverAction}>
                            <input type="hidden" name="driverId" value={driver.id} />
                            <input type="hidden" name="active" value={driver.isActive ? "false" : "true"} />
                            <Button variant="ghost" type="submit" className="!px-1.5 !py-1 text-[11px]">
                              {driver.isActive ? "Deactivate" : "Reactivate"}
                            </Button>
                          </form>
                        </>
                      ) : null}
                    </div>
                  </Td>
                </tr>
              ))}
            </Table>
          </div>
        </Card>
      )}

      <p className="mt-3 text-xs leading-relaxed text-slate-500">
        Note: an anomaly is an observation, not a finding of guilt. Sensor faults, calibration drift and
        missing data all produce the same alert patterns, which is why every alert carries a severity and
        a verification workflow.
      </p>
    </>
  );
}
