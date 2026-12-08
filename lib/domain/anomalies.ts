/**
 * Rule-based anomaly detection.
 *
 * Important product rule: a single abnormal reading is evidence to investigate,
 * never proof of theft. Every rule documents the alternative explanations
 * (sensor fault, calibration drift, missing data) in `message`.
 */

import { isFiniteNumber, round2 } from "./units";
import type { AnomalySeverity } from "./types";

export type AnomalyCategory =
  | "fuel_level_drop"
  | "excess_consumption"
  | "refuel_mismatch"
  | "stationary_fuel_loss"
  | "erratic_fuel_fluctuation"
  | "fuel_sensor_disconnected"
  | "gps_disconnected"
  | "mileage_deviation";

export const ANOMALY_CATEGORY_LABELS: Record<AnomalyCategory, string> = {
  fuel_level_drop: "Sudden fuel level drop",
  excess_consumption: "Excess fuel consumption",
  refuel_mismatch: "Refuelling quantity mismatch",
  stationary_fuel_loss: "Fuel loss while stationary",
  erratic_fuel_fluctuation: "Erratic fuel level fluctuation",
  fuel_sensor_disconnected: "Fuel sensor disconnection",
  gps_disconnected: "GPS disconnection",
  mileage_deviation: "Mileage deviation",
};

export interface DetectedAnomaly {
  category: AnomalyCategory;
  severity: AnomalySeverity;
  occurredAt: string;
  title: string;
  message: string;
  observedValue: number | null;
  expectedValue: number | null;
  difference: number | null;
  unit: string | null;
  evidence: Record<string, unknown>;
  /** Stable key so re-running detection does not duplicate alerts. */
  dedupeKey: string;
}

export interface LevelReading {
  litres: number;
  recordedAt: Date | string;
}

function iso(value: Date | string): string {
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

function minutesBetween(a: Date | string, b: Date | string): number {
  const at = (v: Date | string) => (v instanceof Date ? v : new Date(v)).getTime();
  return Math.abs(at(b) - at(a)) / 60_000;
}

function hourBucket(value: Date | string): string {
  return iso(value).slice(0, 13).replace(/[-:T]/g, "");
}

function dayBucket(value: Date | string): string {
  return iso(value).slice(0, 10).replace(/-/g, "");
}

/**
 * Rule 1 — a large fuel-level drop between two consecutive readings.
 * Explained by: a genuine theft/fuel transfer, a sensor glitch, a tank
 * replacement, or a reading taken on a slope.
 */
export function detectSuddenFuelDrop(
  vehicleId: string,
  readings: LevelReading[],
  options: { tankCapacityLitres?: number | null; minDropLitres?: number; minDropPercent?: number; maxWindowMinutes?: number } = {},
): DetectedAnomaly[] {
  const minDropLitres = options.minDropLitres ?? 15;
  const minDropPercent = options.minDropPercent ?? 10;
  const maxWindow = options.maxWindowMinutes ?? 30;
  const capacity = isFiniteNumber(options.tankCapacityLitres) ? options.tankCapacityLitres : null;

  const sorted = [...readings]
    .filter((r) => isFiniteNumber(r.litres))
    .sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime());

  const found: DetectedAnomaly[] = [];
  for (let i = 1; i < sorted.length; i += 1) {
    const before = sorted[i - 1];
    const after = sorted[i];
    const drop = before.litres - after.litres;
    if (drop <= 0) continue;

    const percentOfTank = capacity && capacity > 0 ? (drop / capacity) * 100 : null;
    const threshold = Math.max(minDropLitres, percentOfTank !== null ? (capacity! * minDropPercent) / 100 : 0);
    if (drop < threshold) continue;
    if (minutesBetween(before.recordedAt, after.recordedAt) > maxWindow) continue;

    found.push({
      category: "fuel_level_drop",
      severity: drop >= 40 ? "critical" : drop >= 25 ? "high" : "medium",
      occurredAt: iso(after.recordedAt),
      title: `Fuel level fell ${round2(drop)} L in ${Math.round(minutesBetween(before.recordedAt, after.recordedAt))} min`,
      message:
        "A drop this fast is not explainable by driving. Possible causes: fuel drained or transferred, a sensor glitch, or a reading taken on uneven ground. Verify before drawing conclusions.",
      observedValue: round2(after.litres),
      expectedValue: round2(before.litres),
      difference: round2(-drop),
      unit: "L",
      evidence: { before: before.litres, after: after.litres, windowMinutes: minutesBetween(before.recordedAt, after.recordedAt) },
      dedupeKey: `fuel_level_drop:${vehicleId}:${iso(before.recordedAt)}:${iso(after.recordedAt)}`,
    });
  }
  return found;
}

/**
 * Rule 2 — fuel disappeared while the truck was not moving.
 * `stationary` comes from GPS speed; when GPS is unavailable the rule is skipped.
 */
export function detectStationaryFuelLoss(
  vehicleId: string,
  samples: Array<{ litres: number; recordedAt: Date | string; stationary: boolean | null }>,
  options: { minLossLitres?: number } = {},
): DetectedAnomaly[] {
  const minLoss = options.minLossLitres ?? 5;
  const found: DetectedAnomaly[] = [];
  const sorted = [...samples].sort(
    (a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime(),
  );

  for (let i = 1; i < sorted.length; i += 1) {
    const before = sorted[i - 1];
    const after = sorted[i];
    if (before.stationary !== true || after.stationary !== true) continue;
    const loss = before.litres - after.litres;
    if (loss < minLoss) continue;

    found.push({
      category: "stationary_fuel_loss",
      severity: loss >= 20 ? "critical" : loss >= 10 ? "high" : "medium",
      occurredAt: iso(after.recordedAt),
      title: `Fuel dropped ${round2(loss)} L while the vehicle was stationary`,
      message:
        "Fuel level decreased without movement. Possible causes: theft while parked, sensor drift, or an idling/auxiliary load not captured by the readings.",
      observedValue: round2(after.litres),
      expectedValue: round2(before.litres),
      difference: round2(-loss),
      unit: "L",
      evidence: { stationary: true, from: iso(before.recordedAt), to: iso(after.recordedAt) },
      dedupeKey: `stationary_fuel_loss:${vehicleId}:${hourBucket(after.recordedAt)}`,
    });
  }
  return found;
}

/** Rule 3 — a computed period consumed materially more fuel than the distance justifies. */
export function detectExcessConsumption(
  vehicleId: string,
  periods: Array<{
    label: string;
    periodStart: Date | string;
    expectedLitres: number;
    actualLitres: number;
    varianceLitres: number;
    variancePercent: number | null;
  }>,
  options: { minVarianceLitres?: number; minVariancePercent?: number } = {},
): DetectedAnomaly[] {
  const minLitres = options.minVarianceLitres ?? 10;
  const minPercent = options.minVariancePercent ?? 10;
  const found: DetectedAnomaly[] = [];

  for (const p of periods) {
    if (p.varianceLitres <= 0) continue;
    if (p.varianceLitres < minLitres) continue;
    if ((p.variancePercent ?? 0) < minPercent) continue;

    found.push({
      category: "excess_consumption",
      severity: p.varianceLitres >= 50 ? "critical" : p.varianceLitres >= 25 ? "high" : "medium",
      occurredAt: iso(p.periodStart),
      title: `Excess consumption of ${round2(p.varianceLitres)} L for ${p.label}`,
      message:
        "Actual fuel used is higher than the distance and expected mileage justify. Check load, terrain, idling, tyre pressure and the closing reading before treating this as a loss.",
      observedValue: round2(p.actualLitres),
      expectedValue: round2(p.expectedLitres),
      difference: round2(p.varianceLitres),
      unit: "L",
      evidence: { period: p.label, variancePercent: p.variancePercent },
      dedupeKey: `excess_consumption:${vehicleId}:${dayBucket(p.periodStart)}`,
    });
  }
  return found;
}

/** Rule 4 — refuelling quantity did not match the measured tank increase. */
export function anomalyFromRefuel(params: {
  vehicleId: string;
  refuelId: string;
  occurredAt: Date | string;
  claimedLitres: number;
  measuredLitres: number | null;
  varianceLitres: number | null;
  severity: "low" | "medium" | "high";
  flags: string[];
}): DetectedAnomaly | null {
  if (params.varianceLitres === null) return null;
  return {
    category: "refuel_mismatch",
    severity: params.severity === "high" ? "high" : "medium",
    occurredAt: iso(params.occurredAt),
    title: `Refuelling mismatch of ${round2(Math.abs(params.varianceLitres))} L`,
    message:
      "The litres on the receipt differ from the fuel that entered the tank. Possible causes: short delivery by the pump, air in the tank, sensor calibration error, or a false claim.",
    observedValue: round2(params.measuredLitres ?? 0),
    expectedValue: round2(params.claimedLitres),
    difference: round2(params.varianceLitres),
    unit: "L",
    evidence: { refuelId: params.refuelId, flags: params.flags },
    dedupeKey: `refuel_mismatch:${params.refuelId}`,
  };
}

/** Rule 5 — the level moves up and down repeatedly without refuelling (sensor fault pattern). */
export function detectErraticFluctuation(
  vehicleId: string,
  readings: LevelReading[],
  options: { maxSwingLitres?: number; windowMinutes?: number; minReversals?: number } = {},
): DetectedAnomaly[] {
  const maxSwing = options.maxSwingLitres ?? 25;
  const windowMinutes = options.windowMinutes ?? 60;
  const minReversals = options.minReversals ?? 3;

  const sorted = [...readings]
    .filter((r) => isFiniteNumber(r.litres))
    .sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime());

  const found: DetectedAnomaly[] = [];
  let window: LevelReading[] = [];

  for (const reading of sorted) {
    window.push(reading);
    window = window.filter((r) => minutesBetween(r.recordedAt, reading.recordedAt) <= windowMinutes);
    if (window.length < 4) continue;

    let reversals = 0;
    let maxDelta = 0;
    let lastDirection = 0;
    for (let i = 1; i < window.length; i += 1) {
      const delta = window[i].litres - window[i - 1].litres;
      maxDelta = Math.max(maxDelta, Math.abs(delta));
      const direction = delta > 0.5 ? 1 : delta < -0.5 ? -1 : 0;
      if (direction !== 0) {
        if (lastDirection !== 0 && direction !== lastDirection) reversals += 1;
        lastDirection = direction;
      }
    }

    if (reversals >= minReversals && maxDelta < maxSwing) {
      found.push({
        category: "erratic_fuel_fluctuation",
        severity: "low",
        occurredAt: iso(window[window.length - 1].recordedAt),
        title: "Fuel level oscillating without refuelling",
        message:
          "This pattern usually indicates a sensor or wiring problem rather than fuel movement. Recalibrate or inspect the sender before treating any reading as reliable.",
        observedValue: round2(maxDelta),
        expectedValue: null,
        difference: null,
        unit: "L",
        evidence: { reversals, windowMinutes, samples: window.length },
        dedupeKey: `erratic_fuel_fluctuation:${vehicleId}:${hourBucket(window[window.length - 1].recordedAt)}`,
      });
      window = [reading];
    }
  }
  return found;
}

/**
 * Rules 6 & 7 — device silence.
 *
 * The default is deliberately 8 hours, not 1–2: a truck parked overnight with a
 * tracker that reports less often is normal, and an alert every night would train
 * owners to ignore the feed.
 */
export function detectDeviceDisconnection(params: {
  vehicleId: string;
  deviceType: "gps" | "fuel_sensor";
  lastSeenAt: Date | string | null;
  now?: Date;
  maxGapHours?: number;
}): DetectedAnomaly | null {
  const maxGapHours = params.maxGapHours ?? 8;
  const now = params.now ?? new Date();
  if (!params.lastSeenAt) return null;

  const last = new Date(params.lastSeenAt);
  if (Number.isNaN(last.getTime())) return null;
  const gapHours = (now.getTime() - last.getTime()) / 3_600_000;
  if (gapHours < maxGapHours) return null;

  const isGps = params.deviceType === "gps";
  const category: AnomalyCategory = isGps ? "gps_disconnected" : "fuel_sensor_disconnected";
  return {
    category,
    severity: gapHours >= 24 ? "high" : "medium",
    occurredAt: last.toISOString(),
    title: `${isGps ? "GPS" : "Fuel sensor"} silent for ${round2(gapHours)} hours`,
    message: isGps
      ? "No location data received. Distance travelled cannot be verified until the device reports again."
      : "No fuel-level data received. Consumption figures for this window are estimated, not measured.",
    observedValue: round2(gapHours),
    expectedValue: maxGapHours,
    difference: round2(gapHours - maxGapHours),
    unit: "h",
    evidence: { lastSeenAt: last.toISOString(), deviceType: params.deviceType },
    dedupeKey: `${category}:${params.vehicleId}:${dayBucket(last)}`,
  };
}

/** Rule 8 — measured mileage is materially worse than the vehicle's expected mileage. */
export function detectMileageDeviation(params: {
  vehicleId: string;
  periodLabel: string;
  periodStart: Date | string;
  distanceKm: number;
  actualMileageKmpl: number;
  expectedMileageKmpl: number;
  tolerancePercent?: number;
  minDistanceKm?: number;
}): DetectedAnomaly | null {
  const tolerance = params.tolerancePercent ?? 15;
  const minDistance = params.minDistanceKm ?? 50;
  if (params.distanceKm < minDistance) return null;
  if (params.expectedMileageKmpl <= 0) return null;

  const deviationPercent =
    ((params.expectedMileageKmpl - params.actualMileageKmpl) / params.expectedMileageKmpl) * 100;
  if (deviationPercent <= tolerance) return null;

  return {
    category: "mileage_deviation",
    severity: deviationPercent >= 30 ? "high" : "medium",
    occurredAt: iso(params.periodStart),
    title: `Mileage ${round2(params.actualMileageKmpl)} km/l vs expected ${round2(params.expectedMileageKmpl)} km/l`,
    message:
      "Distance and fuel do not reconcile with the vehicle's expected mileage. Check overloading, route, idling and sensor calibration before investigating the driver.",
    observedValue: round2(params.actualMileageKmpl),
    expectedValue: round2(params.expectedMileageKmpl),
    difference: round2(-deviationPercent),
    unit: "km/l",
    evidence: { period: params.periodLabel, distanceKm: params.distanceKm, deviationPercent: round2(deviationPercent) },
    dedupeKey: `mileage_deviation:${params.vehicleId}:${dayBucket(params.periodStart)}`,
  };
}
