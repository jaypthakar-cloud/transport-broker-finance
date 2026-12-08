/**
 * Fuel Intelligence Engine — the heart of the product.
 *
 * It compares what a vehicle SHOULD have consumed (distance / expected mileage)
 * with what it ACTUALLY consumed (opening + refuelled − closing).
 *
 * Deliberately pure: no database, no HTTP, no React. Every branch is unit
 * tested so the numbers an owner sees can be trusted.
 */

import { expectedLitresFor, isFiniteNumber, kilometresPerLitre, round2 } from "./units";
import type { ConsumptionQuality } from "./types";

export interface FuelConsumptionInput {
  distanceKm: number;
  /** Vehicle-specific expectation in km per litre. */
  expectedMileageKmpl: number;
  openingLitres: number | null;
  /** Fuel put in during the period (from refuelling events). */
  fuelAddedLitres?: number;
  closingLitres: number | null;
  tankCapacityLitres?: number | null;
}

export type FuelAssessment = "on_target" | "excess_consumption" | "under_consumption" | "insufficient_data";

export interface FuelConsumptionResult {
  distanceKm: number;
  expectedLitres: number | null;
  actualLitres: number | null;
  /** positive = more fuel used than expected (potential loss/theft). */
  varianceLitres: number | null;
  variancePercent: number | null;
  actualMileageKmpl: number | null;
  assessment: FuelAssessment;
  quality: ConsumptionQuality;
  warnings: string[];
}

export interface FuelEngineOptions {
  /** Percentage above expectation before we call it excess consumption. */
  excessThresholdPercent?: number;
  /** Absolute litres below which variance is treated as measurement noise. */
  excessThresholdLitres?: number;
  underThresholdPercent?: number;
  underThresholdLitres?: number;
}

const DEFAULTS: Required<FuelEngineOptions> = {
  excessThresholdPercent: 10,
  excessThresholdLitres: 2,
  underThresholdPercent: 10,
  underThresholdLitres: 2,
};

export function computeFuelConsumption(
  input: FuelConsumptionInput,
  options: FuelEngineOptions = {},
): FuelConsumptionResult {
  const opts = { ...DEFAULTS, ...options };
  const warnings: string[] = [];

  const distanceKm = round2(isFiniteNumber(input.distanceKm) && input.distanceKm > 0 ? input.distanceKm : 0);
  const fuelAdded = round2(
    isFiniteNumber(input.fuelAddedLitres) && input.fuelAddedLitres > 0 ? input.fuelAddedLitres : 0,
  );

  const opening = isFiniteNumber(input.openingLitres) ? input.openingLitres : null;
  const closing = isFiniteNumber(input.closingLitres) ? input.closingLitres : null;

  if (opening !== null && opening < 0) warnings.push("Opening fuel reading is negative and was ignored.");
  if (closing !== null && closing < 0) warnings.push("Closing fuel reading is negative and was ignored.");

  const capacity = isFiniteNumber(input.tankCapacityLitres) && input.tankCapacityLitres > 0
    ? input.tankCapacityLitres
    : null;

  const expected = expectedLitresFor(distanceKm, input.expectedMileageKmpl);
  if (expected === null) {
    warnings.push("Expected consumption needs a distance above zero and a vehicle mileage above zero.");
  }

  let actual: number | null = null;
  if (opening !== null && opening >= 0 && closing !== null && closing >= 0) {
    actual = round2(opening + fuelAdded - closing);
    if (actual < 0) {
      warnings.push(
        "Closing fuel exceeds opening fuel plus refuelling. Check for a missing refuelling event or a sensor jump.",
      );
      actual = null;
    }
    if (capacity !== null) {
      if (opening > capacity * 1.02) {
        warnings.push("Opening reading is above the recorded tank capacity — check sensor calibration.");
      }
      if (closing > capacity * 1.02) {
        warnings.push("Closing reading is above the recorded tank capacity — check sensor calibration.");
      }
    }
  } else {
    warnings.push(
      "Actual consumption needs both an opening and a closing fuel reading; none is estimated here.",
    );
  }

  if (actual === null || expected === null) {
    return {
      distanceKm,
      expectedLitres: expected,
      actualLitres: actual,
      varianceLitres: null,
      variancePercent: null,
      actualMileageKmpl: actual !== null ? kilometresPerLitre(distanceKm, actual) : null,
      assessment: "insufficient_data",
      quality: "insufficient",
      warnings,
    };
  }

  const variance = round2(actual - expected);
  const variancePercent = expected > 0 ? round2((variance / expected) * 100) : null;

  let assessment: FuelAssessment = "on_target";
  if (
    variancePercent !== null &&
    variancePercent > opts.excessThresholdPercent &&
    variance > opts.excessThresholdLitres
  ) {
    assessment = "excess_consumption";
  } else if (
    variancePercent !== null &&
    variancePercent < -opts.underThresholdPercent &&
    variance < -opts.underThresholdLitres
  ) {
    assessment = "under_consumption";
    warnings.push("Less fuel was used than expected — verify the distance and the closing reading.");
  }

  if (distanceKm === 0) {
    warnings.push("No distance was covered in this period, so mileage cannot be computed.");
  }

  return {
    distanceKm,
    expectedLitres: expected,
    actualLitres: actual,
    varianceLitres: variance,
    variancePercent,
    actualMileageKmpl: kilometresPerLitre(distanceKm, actual),
    assessment,
    quality: "verified",
    warnings,
  };
}

/**
 * The documented worked example, used by tests and by the "How this is
 * calculated" help panel in the UI.
 */
export const WORKED_EXAMPLE = {
  openingLitres: 100,
  distanceKm: 200,
  expectedMileageKmpl: 4,
  fuelAddedLitres: 0,
  closingLitres: 40,
} as const;
