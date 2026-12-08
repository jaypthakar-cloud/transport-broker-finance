"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

export interface MapVehicle {
  id: string;
  registrationNumber: string;
  lat: number;
  lng: number;
  status: string;
  fuelLitres: number | null;
  lastSeenLabel: string;
  source: string;
}

/**
 * Provider-independent map layer.
 *
 * Leaflet + OpenStreetMap tiles today. Swapping to Mapbox, Google or an offline
 * tile server only changes this component; the pages pass plain coordinates.
 */
export function FleetMap({ vehicles }: { vehicles: MapVehicle[] }) {
  const container = useRef<HTMLDivElement | null>(null);
  const map = useRef<L.Map | null>(null);
  const markers = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!container.current || map.current) return;

    const instance = L.map(container.current, {
      center: [22.6, 72.8], // central Gujarat
      zoom: 7,
      scrollWheelZoom: true,
    });
    map.current = instance;

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      maxZoom: 18,
    }).addTo(instance);

    markers.current = L.layerGroup().addTo(instance);

    return () => {
      instance.remove();
      map.current = null;
      markers.current = null;
    };
  }, []);

  useEffect(() => {
    const group = markers.current;
    const instance = map.current;
    if (!group || !instance) return;

    group.clearLayers();
    if (vehicles.length === 0) return;

    for (const vehicle of vehicles) {
      const icon = L.divIcon({
        className: "",
        html: `<div style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:9999px;background:${vehicle.status === "active" ? "#1d4ed8" : "#64748b"};border:2px solid white;box-shadow:0 1px 4px rgba(15,23,42,.45);color:white;font-size:11px;font-weight:700">${vehicle.registrationNumber.slice(-4, -2) || "TR"}</div>`,
        iconSize: [26, 26],
        iconAnchor: [13, 13],
      });

      L.marker([vehicle.lat, vehicle.lng], { icon })
        .bindPopup(
          `<strong>${vehicle.registrationNumber}</strong><br/>Fuel: ${
            vehicle.fuelLitres === null ? "no reading" : `${vehicle.fuelLitres} L`
          }<br/>Last ping: ${vehicle.lastSeenLabel}<br/><span style="color:#64748b">${vehicle.source}</span>`,
        )
        .addTo(group);
    }

    const bounds = L.latLngBounds(vehicles.map((v) => [v.lat, v.lng] as [number, number]));
    instance.fitBounds(bounds.pad(0.25), { maxZoom: 11 });
  }, [vehicles]);

  return <div ref={container} className="h-full w-full" />;
}
