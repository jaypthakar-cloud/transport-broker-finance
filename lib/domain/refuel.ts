/**
 * Refuelling verification: the claim on the receipt vs the fuel that actually
 * entered the tank.
 */

import { isFiniteNumber, round2 } from "./units";

export interface RefuelVerificationInput {
  claimedLitres: number;
  /** Increase measured from fuel-level readings around the event. */
  measuredDeltaLitres: number | null;
  tankCapacityLitres?: number | null;
  pricePerLitre?: number | null;
  tolerancePercent?: number;
  /** Fuel level just before refuelling, when known. */
  tankLevelBeforeLitres?: number | null;
}

export type RefuelStatus = "pending_verification" | "verified" | "mismatch";

export interface RefuelVerificationResult {
  status: RefuelStatus;
  varianceLitres: number | null;
  variancePercent: number | null;
  totalAmount: number | null;
  severity: "none" | "low" | "medium" | "high";
  flags: string[];
}

export const REFUEL_FLAGS = {
  claimedExceedsCapacity: "claimed_exceeds_tank_capacity",
  measuredExceedsCapacity: "measured_increase_exceeds_capacity",
  aboveTolerance: "variance_above_tolerance",
  noMeasurement: "no_fuel_measurement_available",
  implausiblePrice: "implausible_price",
} as const;

export function verifyRefuel(input: RefuelVerificationInput): RefuelVerificationResult {
  const tolerancePercent = input.tolerancePercent ?? 5;
  const flags: string[] = [];

  const claimed = round2(input.claimedLitres);
  const capacity =
    isFiniteNumber(input.tankCapacityLitres) && input.tankCapacityLitres > 0
      ? input.tankCapacityLitres
      : null;

  const totalAmount =
    isFiniteNumber(input.pricePerLitre) && input.pricePerLitre > 0
      ? round2(claimed * input.pricePerLitre)
      : null;
  if (isFiniteNumber(input.pricePerLitre) && input.pricePerLitre > 0 && (input.pricePerLitre < 40 || input.pricePerLitre > 200)) {
    flags.push(REFUEL_FLAGS.implausiblePrice);
  }

  const measured =
    isFiniteNumber(input.measuredDeltaLitres) && input.measuredDeltaLitres >= 0
      ? round2(input.measuredDeltaLitres)
      : null;

  let status: RefuelStatus = "pending_verification";
  let severity: RefuelVerificationResult["severity"] = "none";
  let variance: number | null = null;
  let variancePercent: number | null = null;

  if (capacity !== null && claimed > capacity * 1.001) {
    flags.push(REFUEL_FLAGS.claimedExceedsCapacity);
    status = "mismatch";
    severity = "high";
  }

  if (measured === null) {
    flags.push(REFUEL_FLAGS.noMeasurement);
    return { status, varianceLitres: null, variancePercent: null, totalAmount, severity, flags };
  }

  variance = round2(claimed - measured);
  variancePercent = measured > 0 ? round2((variance / measured) * 100) : null;

  if (capacity !== null && measured > capacity * 1.05) {
    flags.push(REFUEL_FLAGS.measuredExceedsCapacity);
  }
  if (capacity !== null && isFiniteNumber(input.tankLevelBeforeLitres)) {
    const before = input.tankLevelBeforeLitres ?? 0;
    if (before + measured > capacity * 1.05) {
      flags.push(REFUEL_FLAGS.measuredExceedsCapacity);
    }
  }

  if (status !== "mismatch") {
    const toleranceLitres = Math.max((measured * tolerancePercent) / 100, 2);
    if (Math.abs(variance) <= toleranceLitres) {
      status = "verified";
    } else {
      status = "mismatch";
      flags.push(REFUEL_FLAGS.aboveTolerance);
      severity = Math.abs(variancePercent ?? 0) > 15 || Math.abs(variance) > 20 ? "high" : "medium";
    }
  }

  if (severity === "none" && flags.length > 0) severity = "medium";

  return { status, varianceLitres: variance, variancePercent, totalAmount, severity, flags };
}

/** Fuel consumed between two level readings; null when either is missing. */
export function levelBasedConsumption(
  openingLitres: number | null,
  closingLitres: number | null,
  fuelAddedLitres = 0,
): number | null {
  if (!isFiniteNumber(openingLitres) || !isFiniteNumber(closingLitres)) return null;
  const used = openingLitres + fuelAddedLitres - closingLitres;
  return used >= 0 ? round2(used) : null;
}

/** Cost of a refuelling, or of fuel burned, in INR. */
export function fuelCost(litres: number, pricePerLitre: number): number | null {
  if (!isFiniteNumber(litres) || !isFiniteNumber(pricePerLitre)) return null;
  if (litres < 0 || pricePerLitre < 0) return null;
  return round2(litres * pricePerLitre);
}
