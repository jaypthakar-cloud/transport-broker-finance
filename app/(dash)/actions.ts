"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { requireWritable } from "@/lib/auth/context";
import {
  createVehicle,
  updateVehicle,
  setVehicleActive,
  assignDriver,
  type VehicleCategory,
} from "@/lib/services/vehicles";
import {
  createDriver,
  updateDriver,
  setDriverActive,
  assignDriverToVehicle,
} from "@/lib/services/drivers";
import { addFuelReading, addTrip } from "@/lib/services/telemetry";
import { createRefuel, reviewRefuel } from "@/lib/services/refuelling";
import { simulateVehicle, type SimulationScenario } from "@/lib/services/simulation";
import { recomputeIntelligence } from "@/lib/services/intelligence";
import { updateAlertStatus, type AnomalyStatus } from "@/lib/services/alerts";
import { createGpsDevice, createFuelSensor, setDeviceActive } from "@/lib/services/devices";
import { updateOrganization } from "@/lib/services/organization";
import { vehicleSchema, driverSchema, refuelSchema, tripSchema } from "@/lib/validation";
import { istDateTime, messageFor, optionalStr, str } from "@/lib/action-utils";

/**
 * Runs a mutation and then redirects with a human-readable banner.
 *
 * `redirect()` works by throwing NEXT_REDIRECT, so it must never be called
 * inside the try block — otherwise the catch would turn a success into an error.
 */
async function perform(
  path: string,
  work: () => Promise<string>,
  extra: Record<string, string> = {},
): Promise<never> {
  let error: unknown = null;
  let ok: string | null = null;

  try {
    ok = await work();
  } catch (caught) {
    error = caught;
  }

  if (error) {
    redirect(`${path}?error=${encodeURIComponent(messageFor(error))}`);
  }

  revalidatePath(path);
  const params = new URLSearchParams(extra);
  if (ok) params.set("ok", ok);
  const query = params.toString();
  redirect(query ? `${path}?${query}` : path);
}

function countOrUndefined(formData: FormData, name: string): string | undefined {
  return optionalStr(formData, name);
}

// ---------------------------------------------------------------------------
// Vehicles
// ---------------------------------------------------------------------------
export async function createVehicleAction(formData: FormData) {
  await perform("/vehicles", async () => {
    const ctx = await requireWritable();
    const parsed = vehicleSchema.parse({
      registrationNumber: str(formData, "registrationNumber"),
      manufacturer: optionalStr(formData, "manufacturer"),
      model: optionalStr(formData, "model"),
      manufacturingYear: countOrUndefined(formData, "manufacturingYear"),
      category: str(formData, "category") || "hcv",
      fuelType: str(formData, "fuelType") || "diesel",
      tankCapacityLitres: str(formData, "tankCapacityLitres"),
      expectedMileageKmpl: str(formData, "expectedMileageKmpl"),
      assignedDriverId: optionalStr(formData, "assignedDriverId"),
      notes: optionalStr(formData, "notes"),
    });
    await createVehicle(ctx, { ...parsed, category: parsed.category as VehicleCategory });
    return "Vehicle added to your fleet.";
  });
}

export async function updateVehicleAction(formData: FormData) {
  const vehicleId = str(formData, "vehicleId");
  await perform(`/vehicles/${vehicleId}`, async () => {
    const ctx = await requireWritable();
    const parsed = vehicleSchema.parse({
      registrationNumber: str(formData, "registrationNumber"),
      manufacturer: optionalStr(formData, "manufacturer"),
      model: optionalStr(formData, "model"),
      manufacturingYear: countOrUndefined(formData, "manufacturingYear"),
      category: str(formData, "category") || "hcv",
      fuelType: str(formData, "fuelType") || "diesel",
      tankCapacityLitres: str(formData, "tankCapacityLitres"),
      expectedMileageKmpl: str(formData, "expectedMileageKmpl"),
      assignedDriverId: optionalStr(formData, "assignedDriverId"),
      notes: optionalStr(formData, "notes"),
    });
    await updateVehicle(ctx, vehicleId, { ...parsed, category: parsed.category as VehicleCategory });
    await recomputeIntelligence(ctx, { vehicleId, days: 30 });
    return "Vehicle details updated.";
  });
}

export async function toggleVehicleAction(formData: FormData) {
  const vehicleId = str(formData, "vehicleId");
  const active = str(formData, "active") === "true";
  await perform("/vehicles", async () => {
    const ctx = await requireWritable();
    await setVehicleActive(ctx, vehicleId, active);
    return active ? "Vehicle reactivated." : "Vehicle deactivated. Its history is kept.";
  });
}

export async function assignDriverAction(formData: FormData) {
  const vehicleId = str(formData, "vehicleId");
  const driverId = optionalStr(formData, "driverId") ?? null;
  const returnTo = optionalStr(formData, "returnTo") ?? "/vehicles";
  await perform(returnTo, async () => {
    const ctx = await requireWritable();
    await assignDriver(ctx, vehicleId, driverId);
    return driverId ? "Driver assigned." : "Driver unassigned.";
  });
}

// ---------------------------------------------------------------------------
// Drivers
// ---------------------------------------------------------------------------
export async function createDriverAction(formData: FormData) {
  await perform("/drivers", async () => {
    const ctx = await requireWritable();
    const parsed = driverSchema.parse({
      name: str(formData, "name"),
      contactNumber: str(formData, "contactNumber"),
      licenseNumber: optionalStr(formData, "licenseNumber"),
      notes: optionalStr(formData, "notes"),
    });
    await createDriver(ctx, parsed);
    return "Driver added.";
  });
}

export async function updateDriverAction(formData: FormData) {
  const driverId = str(formData, "driverId");
  await perform("/drivers", async () => {
    const ctx = await requireWritable();
    const parsed = driverSchema.parse({
      name: str(formData, "name"),
      contactNumber: str(formData, "contactNumber"),
      licenseNumber: optionalStr(formData, "licenseNumber"),
      notes: optionalStr(formData, "notes"),
    });
    await updateDriver(ctx, driverId, parsed);
    return "Driver updated.";
  });
}

export async function toggleDriverAction(formData: FormData) {
  const driverId = str(formData, "driverId");
  const active = str(formData, "active") === "true";
  await perform("/drivers", async () => {
    const ctx = await requireWritable();
    await setDriverActive(ctx, driverId, active);
    return active ? "Driver reactivated." : "Driver marked inactive.";
  });
}

export async function assignDriverToVehicleAction(formData: FormData) {
  const driverId = str(formData, "driverId");
  const vehicleId = optionalStr(formData, "vehicleId") ?? null;
  await perform("/drivers", async () => {
    const ctx = await requireWritable();
    await assignDriverToVehicle(ctx, driverId, vehicleId);
    return vehicleId ? "Driver assigned to vehicle." : "Driver removed from vehicle.";
  });
}

// ---------------------------------------------------------------------------
// Readings and trips
// ---------------------------------------------------------------------------
export async function addFuelReadingAction(formData: FormData) {
  const vehicleId = str(formData, "vehicleId");
  const path = optionalStr(formData, "returnTo") ?? "/fuel";
  await perform(path, async () => {
    const ctx = await requireWritable();
    const recordedAt = istDateTime(formData, "recordedAt") ?? new Date();
    const litresRaw = optionalStr(formData, "fuelLitres");
    const percentRaw = optionalStr(formData, "tankPercentage");
    const fuelLitres = litresRaw ? Number(litresRaw) : undefined;
    const tankPercentage = percentRaw ? Number(percentRaw) : undefined;

    if (fuelLitres === undefined && tankPercentage === undefined) {
      throw new Error("Enter the fuel level in litres or as a percentage of the tank.");
    }

    await addFuelReading(ctx, {
      vehicleId,
      recordedAt,
      fuelLitres,
      tankPercentage,
      source: "manual",
      quality: "good",
      notes: optionalStr(formData, "notes"),
    });
    await recomputeIntelligence(ctx, { vehicleId, days: 30 });
    return "Fuel reading saved and consumption recalculated.";
  });
}

export async function addTripAction(formData: FormData) {
  const vehicleId = str(formData, "vehicleId");
  const path = optionalStr(formData, "returnTo") ?? "/vehicles";
  await perform(path, async () => {
    const ctx = await requireWritable();
    const parsed = tripSchema.parse({
      vehicleId,
      driverId: optionalStr(formData, "driverId"),
      startedAt: istDateTime(formData, "startedAt") ?? new Date(),
      endedAt: istDateTime(formData, "endedAt") ?? new Date(),
      distanceKm: str(formData, "distanceKm"),
      startLocation: optionalStr(formData, "startLocation"),
      endLocation: optionalStr(formData, "endLocation"),
      source: "manual",
    });
    await addTrip(ctx, parsed);
    await recomputeIntelligence(ctx, { vehicleId, days: 30 });
    return "Trip recorded and consumption recalculated.";
  });
}

// ---------------------------------------------------------------------------
// Refuelling
// ---------------------------------------------------------------------------
export async function createRefuelAction(formData: FormData) {
  const vehicleId = str(formData, "vehicleId");
  await perform("/refuelling", async () => {
    const ctx = await requireWritable();
    const parsed = refuelSchema.parse({
      vehicleId,
      driverId: optionalStr(formData, "driverId"),
      occurredAt: istDateTime(formData, "occurredAt") ?? new Date(),
      locationText: optionalStr(formData, "locationText"),
      claimedLitres: str(formData, "claimedLitres"),
      pricePerLitre: optionalStr(formData, "pricePerLitre"),
      odometerKm: optionalStr(formData, "odometerKm"),
      receiptUrl: optionalStr(formData, "receiptUrl"),
      notes: optionalStr(formData, "notes"),
    });

    const result = await createRefuel(ctx, {
      vehicleId,
      driverId: parsed.driverId,
      occurredAt: parsed.occurredAt,
      locationText: parsed.locationText,
      claimedLitres: parsed.claimedLitres,
      pricePerLitre: parsed.pricePerLitre,
      odometerKm: parsed.odometerKm,
      receiptUrl: parsed.receiptUrl,
      notes: parsed.notes,
    });

    await recomputeIntelligence(ctx, { vehicleId, days: 30 });

    if (result.status === "verified") {
      return "Refuelling recorded and matched the measured tank increase.";
    }
    if (result.status === "mismatch") {
      return `Refuelling recorded, but the claim does not match the tank (${result.varianceLitres ?? 0} L difference). An alert was raised.`;
    }
    return "Refuelling recorded. Waiting for fuel readings to verify the quantity.";
  });
}

export async function reviewRefuelAction(formData: FormData) {
  const refuelId = str(formData, "refuelId");
  const decision = str(formData, "decision") === "rejected" ? "rejected" : "verified";
  await perform("/refuelling", async () => {
    const ctx = await requireWritable();
    await reviewRefuel(ctx, refuelId, decision, optionalStr(formData, "note"));
    return decision === "verified" ? "Marked verified after review." : "Marked rejected after review.";
  });
}

// ---------------------------------------------------------------------------
// Simulation, recompute, alerts, devices, organisation
// ---------------------------------------------------------------------------
export async function simulateAction(formData: FormData) {
  const vehicleId = str(formData, "vehicleId");
  const scenario = (str(formData, "scenario") || "honest") as SimulationScenario;
  const days = Number(str(formData, "days") || "1");
  const returnTo = optionalStr(formData, "returnTo") ?? `/vehicles/${vehicleId}`;
  await perform(returnTo, async () => {
    const ctx = await requireWritable();
    const result = await simulateVehicle(ctx, vehicleId, { days, scenario });
    await recomputeIntelligence(ctx, { vehicleId, days: 30 });
    return `Simulated ${result.days} day(s): ${result.trips} trips, ${result.gpsReadings} GPS pings, ${result.fuelReadings} fuel readings, ${result.refuels} refuelling events. All of it is labelled simulated.`;
  });
}

export async function recomputeAction(formData: FormData) {
  const vehicleId = optionalStr(formData, "vehicleId");
  const returnTo = optionalStr(formData, "returnTo") ?? "/reports";
  await perform(returnTo, async () => {
    const ctx = await requireWritable();
    const result = await recomputeIntelligence(ctx, { vehicleId, days: 30 });
    return `Recomputed ${result.periods} periods for ${result.vehicles} vehicle(s); ${result.anomalies} new alert(s).`;
  });
}

export async function alertStatusAction(formData: FormData) {
  const alertId = str(formData, "alertId");
  const status = str(formData, "status") as AnomalyStatus;
  await perform("/alerts", async () => {
    const ctx = await requireWritable();
    await updateAlertStatus(ctx, alertId, status, optionalStr(formData, "note"));
    return `Alert marked ${status}.`;
  });
}

export async function createGpsDeviceAction(formData: FormData) {
  await perform("/settings", async () => {
    const ctx = await requireWritable();
    const result = await createGpsDevice(ctx, {
      vehicleId: optionalStr(formData, "vehicleId"),
      provider: str(formData, "provider") || "manual",
      externalId: str(formData, "externalId"),
      deviceModel: optionalStr(formData, "deviceModel"),
      protocol: optionalStr(formData, "protocol"),
    });
    await flashToken(result.token);
    return "GPS device registered. Copy its token now — it is shown only once.";
  });
}

export async function createFuelSensorAction(formData: FormData) {
  await perform("/settings", async () => {
    const ctx = await requireWritable();
    const result = await createFuelSensor(ctx, {
      vehicleId: optionalStr(formData, "vehicleId"),
      sensorType: str(formData, "sensorType") || "capacitive",
      externalId: str(formData, "externalId"),
      protocol: optionalStr(formData, "protocol"),
    });
    await flashToken(result.token);
    return "Fuel sensor registered. Copy its token now — it is shown only once.";
  });
}

/** Shows a freshly issued device token once, through a 3-minute httpOnly cookie. */
async function flashToken(token: string): Promise<void> {
  const store = await cookies();
  store.set("ffi_device_token", token, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 180,
    secure: process.env.NODE_ENV === "production",
  });
}

export async function toggleDeviceAction(formData: FormData) {
  const kind = str(formData, "kind") === "fuel_sensor" ? "fuel_sensor" : "gps";
  const deviceId = str(formData, "deviceId");
  const active = str(formData, "active") === "true";
  await perform("/settings", async () => {
    const ctx = await requireWritable();
    await setDeviceActive(ctx, kind, deviceId, active);
    return active ? "Device enabled." : "Device disabled.";
  });
}

export async function updateOrgAction(formData: FormData) {
  await perform("/settings", async () => {
    const ctx = await requireWritable();
    await updateOrganization(ctx, {
      name: str(formData, "name"),
      legalName: optionalStr(formData, "legalName"),
      gstin: optionalStr(formData, "gstin"),
      city: optionalStr(formData, "city"),
      state: optionalStr(formData, "state"),
      contactPhone: optionalStr(formData, "contactPhone"),
    });
    return "Company details saved.";
  });
}
