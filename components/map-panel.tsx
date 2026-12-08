"use client";

import dynamic from "next/dynamic";
import type { MapVehicle } from "./fleet-map";

const FleetMap = dynamic(() => import("./fleet-map").then((m) => m.FleetMap), {
  ssr: false,
  loading: () => (
    <div className="flex h-full items-center justify-center text-sm text-slate-500">Loading map…</div>
  ),
});

export function MapPanel({ vehicles }: { vehicles: MapVehicle[] }) {
  if (vehicles.length === 0) {
    return (
      <div className="flex h-full items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-sm text-slate-500">
        No vehicle has reported a location yet. Add a GPS device or record simulated telemetry to see
        trucks here.
      </div>
    );
  }
  return <FleetMap vehicles={vehicles} />;
}
