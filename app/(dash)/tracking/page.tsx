import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { listVehicles } from "@/lib/services/vehicles";
import { MapPanel } from "@/components/map-panel";
import { Badge, Button, Card, EmptyState, PageHeader, SourceBadge, Table, Td } from "@/components/ui";
import { formatDateTime, formatLitres, formatRelative } from "@/lib/format";
import type { MapVehicle } from "@/components/fleet-map";

export const metadata = { title: "Live tracking · Fleet Fuel Intelligence" };

export default async function TrackingPage() {
  const ctx = await requireContext();
  const vehicles = await listVehicles(ctx);

  const located = vehicles.filter((v) => v.lastLat !== null && v.lastLng !== null);
  const mapVehicles: MapVehicle[] = located.map((v) => ({
    id: v.id,
    registrationNumber: v.registrationNumber,
    lat: v.lastLat!,
    lng: v.lastLng!,
    status: v.status,
    fuelLitres: v.currentFuelLitres,
    lastSeenLabel: formatRelative(v.lastSeenAt),
    source: v.gpsDeviceCount > 0 ? "GPS device" : "Simulated / manual",
  }));

  return (
    <>
      <PageHeader
        title="Live tracking"
        subtitle="Last known position of every truck. Distance is computed from GPS pings with noise, duplicate and impossible-jump filtering, or from odometer readings when the vehicle reports them."
      />

      {vehicles.length === 0 ? (
        <EmptyState
          title="No vehicles to track"
          description="Add a vehicle first, then register a GPS device in Settings or generate simulated telemetry."
          action={
            <Link href="/vehicles">
              <Button>Add a vehicle</Button>
            </Link>
          }
        />
      ) : (
        <>
          <Card padded={false} className="mb-4 overflow-hidden">
            <div className="h-[420px] w-full">
              <MapPanel vehicles={mapVehicles} />
            </div>
          </Card>

          <Card
            title="Vehicle positions"
            subtitle={`${located.length} of ${vehicles.length} vehicles have a known position`}
          >
            <Table head={["Vehicle", "Last position", "Last ping", "Speed source", "Fuel now", "Status"]}>
              {vehicles.map((vehicle) => (
                <tr key={vehicle.id}>
                  <Td>
                    <Link href={`/vehicles/${vehicle.id}`} className="font-medium text-slate-900 hover:text-blue-700">
                      {vehicle.registrationNumber}
                    </Link>
                  </Td>
                  <Td className="font-mono text-xs">
                    {vehicle.lastLat !== null && vehicle.lastLng !== null
                      ? `${vehicle.lastLat.toFixed(5)}, ${vehicle.lastLng.toFixed(5)}`
                      : "No GPS data"}
                  </Td>
                  <Td className="text-xs">
                    <div>{formatDateTime(vehicle.lastSeenAt)}</div>
                    <div className="text-slate-500">{formatRelative(vehicle.lastSeenAt)}</div>
                  </Td>
                  <Td>
                    <SourceBadge source={vehicle.gpsDeviceCount > 0 ? "gps_device" : "simulated"} />
                  </Td>
                  <Td className="tabular">{formatLitres(vehicle.currentFuelLitres)}</Td>
                  <Td>
                    <Badge tone={vehicle.status === "active" ? "green" : vehicle.status === "maintenance" ? "amber" : "gray"}>
                      {vehicle.status}
                    </Badge>
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>

          <p className="mt-3 text-xs leading-relaxed text-slate-500">
            The map layer is provider-independent: coordinates come from the database, and the map
            component can be swapped for any tile provider (Mapbox, Google, an offline tile server)
            without touching the backend. Vehicles with no hardware still appear once simulated or
            manual positions exist.
          </p>
        </>
      )}
    </>
  );
}
