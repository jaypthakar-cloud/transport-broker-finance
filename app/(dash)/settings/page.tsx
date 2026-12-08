import Link from "next/link";
import { cookies } from "next/headers";
import { requireContext } from "@/lib/auth/context";
import { getOrganization, listTeam } from "@/lib/services/organization";
import { deviceHealth, listDevices } from "@/lib/services/devices";
import { listVehicles } from "@/lib/services/vehicles";
import { isLocalDatabase } from "@/lib/db/connection";
import { Flash } from "@/components/flash";
import {
  Badge,
  Button,
  Card,
  Field,
  Input,
  Notice,
  PageHeader,
  Select,
  Table,
  Td,
} from "@/components/ui";
import {
  createFuelSensorAction,
  createGpsDeviceAction,
  toggleDeviceAction,
  updateOrgAction,
} from "../actions";
import { formatDateTime, formatRelative } from "@/lib/format";

export const metadata = { title: "Settings · Fleet Fuel Intelligence" };

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const ctx = await requireContext();
  const params = await searchParams;
  const cookieStore = await cookies();
  const freshToken = cookieStore.get("ffi_device_token")?.value;

  const [org, team, devices, vehicles, health] = await Promise.all([
    getOrganization(ctx),
    listTeam(ctx),
    listDevices(ctx),
    listVehicles(ctx),
    deviceHealth(ctx),
  ]);

  return (
    <>
      <PageHeader
        title="Settings"
        subtitle="Company details, team access, and the hardware registry that connects GPS trackers and fuel sensors."
      />
      <Flash ok={params?.ok} error={params?.error} />

      {freshToken ? (
        <Notice tone="amber">
          Device token (shown once): <code className="font-mono text-xs">{freshToken}</code> — store it in
          the device configuration now. Only a hash is kept in the database, so it cannot be shown again.
        </Notice>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Company profile" subtitle="Shown on reports and invoices">
          <form action={updateOrgAction} className="grid gap-3 sm:grid-cols-2">
            <Field label="Fleet / company name" className="sm:col-span-2">
              <Input name="name" defaultValue={org.name} required disabled={ctx.role !== "owner"} />
            </Field>
            <Field label="Legal name">
              <Input name="legalName" defaultValue={org.legalName ?? ""} disabled={ctx.role !== "owner"} />
            </Field>
            <Field label="GSTIN">
              <Input name="gstin" defaultValue={org.gstin ?? ""} disabled={ctx.role !== "owner"} />
            </Field>
            <Field label="City">
              <Input name="city" defaultValue={org.city ?? ""} disabled={ctx.role !== "owner"} />
            </Field>
            <Field label="State">
              <Input name="state" defaultValue={org.state ?? ""} disabled={ctx.role !== "owner"} />
            </Field>
            <Field label="Contact phone" className="sm:col-span-2">
              <Input name="contactPhone" defaultValue={org.contactPhone ?? ""} disabled={ctx.role !== "owner"} />
            </Field>
            {ctx.role === "owner" ? (
              <div className="sm:col-span-2">
                <Button type="submit">Save company details</Button>
              </div>
            ) : (
              <p className="text-xs text-slate-500 sm:col-span-2">
                Only the organisation owner can edit company details.
              </p>
            )}
          </form>
        </Card>

        <Card title="Team access" subtitle="Roles: owner and manager can change data, viewer is read-only">
          <Table head={["Member", "Email", "Role", "Joined"]}>
            {team.map((member) => (
              <tr key={member.userId}>
                <Td className="text-xs font-medium text-slate-800">{member.fullName ?? "—"}</Td>
                <Td className="text-xs">{member.email ?? "—"}</Td>
                <Td>
                  <Badge tone={member.role === "owner" ? "blue" : member.role === "manager" ? "green" : "gray"}>
                    {member.role}
                  </Badge>
                </Td>
                <Td className="text-xs">{formatDateTime(member.joinedAt)}</Td>
              </tr>
            ))}
          </Table>
          <p className="mt-3 text-xs leading-relaxed text-slate-500">
            Tenant isolation is enforced by Postgres row level security: every query runs as the signed-in
            user, and the database itself refuses rows from another organisation.
          </p>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card title="Register a GPS device" subtitle="Any vendor: Teltonika, Concox, fleet-provider API, DIY tracker">
          {ctx.canWrite ? (
            <form action={createGpsDeviceAction} className="grid gap-3 sm:grid-cols-2">
              <Field label="Vehicle">
                <Select name="vehicleId" defaultValue="">
                  <option value="">Link later</option>
                  {vehicles.map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.registrationNumber}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Provider">
                <Input name="provider" placeholder="Teltonika / Concox / local vendor" defaultValue="manual" />
              </Field>
              <Field label="Device / external ID" hint="The IMEI or the vendor's device ID.">
                <Input name="externalId" required placeholder="868120300000001" />
              </Field>
              <Field label="Model">
                <Input name="deviceModel" placeholder="FMB920" />
              </Field>
              <Field label="Protocol" className="sm:col-span-2" hint="http_push today; adapters can translate vendor protocols.">
                <Input name="protocol" defaultValue="http_push" />
              </Field>
              <div className="sm:col-span-2">
                <Button type="submit">Register GPS device</Button>
              </div>
            </form>
          ) : (
            <p className="text-sm text-slate-500">Your role is read-only.</p>
          )}
        </Card>

        <Card title="Register a fuel sensor" subtitle="Capacitive, ultrasonic, float or ECU-derived">
          {ctx.canWrite ? (
            <form action={createFuelSensorAction} className="grid gap-3 sm:grid-cols-2">
              <Field label="Vehicle">
                <Select name="vehicleId" defaultValue="">
                  <option value="">Link later</option>
                  {vehicles.map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.registrationNumber}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Sensor type">
                <Select name="sensorType" defaultValue="capacitive">
                  <option value="capacitive">Capacitive</option>
                  <option value="ultrasonic">Ultrasonic</option>
                  <option value="float">Float / resistive</option>
                  <option value="obd">OBD / ECU derived</option>
                  <option value="manual">Manual dip</option>
                </Select>
              </Field>
              <Field label="External ID" className="sm:col-span-2">
                <Input name="externalId" required placeholder="SENSOR-0041" />
              </Field>
              <Field label="Protocol" className="sm:col-span-2">
                <Input name="protocol" defaultValue="http_push" />
              </Field>
              <div className="sm:col-span-2">
                <Button type="submit">Register fuel sensor</Button>
              </div>
            </form>
          ) : (
            <p className="text-sm text-slate-500">Your role is read-only.</p>
          )}
        </Card>
      </div>

      <Card title="Registered hardware" subtitle="Connectivity is derived from the last reading received" className="mt-4">
        {devices.length === 0 ? (
          <p className="py-4 text-center text-sm text-slate-500">
            No devices registered. Vehicles without hardware still work using manual or simulated data.
          </p>
        ) : (
          <Table head={["Type", "Vehicle", "Provider", "External ID", "Protocol", "Connectivity", "Last contact", "Token", ""]}>
            {devices.map((device) => (
              <tr key={device.id}>
                <Td>
                  <Badge tone={device.kind === "gps" ? "blue" : "green"}>
                    {device.kind === "gps" ? "GPS" : "Fuel sensor"}
                  </Badge>
                </Td>
                <Td className="text-xs">{device.vehicleRegistration ?? "Unlinked"}</Td>
                <Td className="text-xs">{device.provider}</Td>
                <Td className="font-mono text-xs">{device.externalId}</Td>
                <Td className="text-xs">{device.protocol}</Td>
                <Td>
                  <Badge tone={device.connectivity === "online" ? "green" : device.connectivity === "offline" ? "red" : "gray"}>
                    {device.connectivity}
                  </Badge>
                </Td>
                <Td className="text-xs">{formatRelative(device.lastCommunicationAt)}</Td>
                <Td className="text-xs">{device.hasApiKey ? "Issued" : "None"}</Td>
                <Td>
                  {ctx.canWrite ? (
                    <form action={toggleDeviceAction}>
                      <input type="hidden" name="kind" value={device.kind} />
                      <input type="hidden" name="deviceId" value={device.id} />
                      <input type="hidden" name="active" value={device.isActive ? "false" : "true"} />
                      <Button variant="ghost" type="submit" className="!px-1.5 !py-1 text-[11px]">
                        {device.isActive ? "Disable" : "Enable"}
                      </Button>
                    </form>
                  ) : null}
                </Td>
              </tr>
            ))}
          </Table>
        )}

        {health.length > 0 ? (
          <div className="mt-4">
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Device health snapshot</p>
            <Table head={["Device", "Status", "Silent for"]}>
              {health.map((row) => (
                <tr key={`${row.deviceId}-${row.label}`}>
                  <Td className="text-xs">{row.label}</Td>
                  <Td>
                    <Badge tone={row.status === "online" ? "green" : row.status === "offline" ? "red" : "gray"}>
                      {row.status}
                    </Badge>
                  </Td>
                  <Td className="text-xs">{row.gapHours === null ? "—" : `${row.gapHours} h`}</Td>
                </tr>
              ))}
            </Table>
          </div>
        ) : null}
      </Card>

      <Card title="Ingestion API" subtitle="How a device or vendor pushes readings" className="mt-4">
        <div className="space-y-2 text-xs text-slate-600">
          <p>
            <span className="font-semibold text-slate-800">POST /api/ingest/gps</span> — header{" "}
            <code className="font-mono">Authorization: Bearer &lt;device token&gt;</code>, body{" "}
            <code className="font-mono">
              {`{ "readings": [{ "recordedAt": "2026-12-08T09:15:00Z", "lat": 23.02, "lng": 72.57, "speedKmh": 54, "odometerKm": 128450 }] }`}
            </code>
          </p>
          <p>
            <span className="font-semibold text-slate-800">POST /api/ingest/fuel</span> — header{" "}
            <code className="font-mono">Authorization: Bearer &lt;sensor token&gt;</code>, body{" "}
            <code className="font-mono">
              {`{ "readings": [{ "recordedAt": "2026-12-08T09:15:00Z", "fuelLitres": 184.5, "tankPercentage": 61.5, "quality": "good" }] }`}
            </code>
          </p>
          <p>
            Both endpoints filter GPS noise, ignore duplicates, and compute distance from accepted segments.
            Sensor protocols differ between vendors — adapters translate into this one payload shape.
          </p>
        </div>
      </Card>

      <Card title="Data sources legend" subtitle="Every number in the product carries one of these labels" className="mt-4">
        <ul className="space-y-2 text-xs text-slate-600">
          <li>
            <Badge tone="gray">Manual</Badge> entered by a person. Useful and legitimate, but not independently
            verified.
          </li>
          <li>
            <Badge tone="purple">Simulated</Badge> generated by the built-in simulator for vehicles without
            hardware. Never shown as real data.
          </li>
          <li>
            <Badge tone="blue">GPS device</Badge> received from a registered tracker through the ingestion API.
          </li>
          <li>
            <Badge tone="green">Fuel sensor</Badge> measured by an installed sensor. Consumption computed from
            sensor readings at both ends is marked “verified”.
          </li>
        </ul>
        <p className="mt-3 text-xs text-slate-500">
          Database driver: <strong>{isLocalDatabase() ? "embedded Postgres (.data/pglite)" : "Postgres (DATABASE_URL)"}</strong>.
          See <code className="font-mono">docs/ARCHITECTURE.md</code> for the deployment path to Supabase.
        </p>
        <p className="mt-2 text-xs text-slate-500">
          Need the calculation rules?{" "}
          <Link href="/fuel" className="font-medium text-blue-600 hover:underline">
            Fuel monitoring
          </Link>{" "}
          shows the worked example with live methodology notes.
        </p>
      </Card>
    </>
  );
}
