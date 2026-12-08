import { describe, expect, it } from "vitest";
import { computeFuelConsumption, WORKED_EXAMPLE } from "../fuel";

describe("computeFuelConsumption", () => {
  it("reproduces the documented worked example: 200 km at 4 km/l, 100 L → 40 L", () => {
    const result = computeFuelConsumption(WORKED_EXAMPLE);

    expect(result.distanceKm).toBe(200);
    expect(result.expectedLitres).toBe(50);
    expect(result.actualLitres).toBe(60);
    expect(result.varianceLitres).toBe(10);
    expect(result.variancePercent).toBe(20);
    expect(result.actualMileageKmpl).toBe(3.33);
    expect(result.assessment).toBe("excess_consumption");
    expect(result.quality).toBe("verified");
  });

  it("includes fuel added during the period in the mass balance", () => {
    const result = computeFuelConsumption({
      distanceKm: 400,
      expectedMileageKmpl: 4,
      openingLitres: 100,
      fuelAddedLitres: 120,
      closingLitres: 120,
    });

    // 100 + 120 - 120 = 100 L actually consumed; expected 400/4 = 100 L.
    expect(result.expectedLitres).toBe(100);
    expect(result.actualLitres).toBe(100);
    expect(result.varianceLitres).toBe(0);
    expect(result.assessment).toBe("on_target");
  });

  it("reports insufficient data instead of guessing when a reading is missing", () => {
    const result = computeFuelConsumption({
      distanceKm: 200,
      expectedMileageKmpl: 4,
      openingLitres: null,
      closingLitres: 40,
    });

    expect(result.expectedLitres).toBe(50);
    expect(result.actualLitres).toBeNull();
    expect(result.varianceLitres).toBeNull();
    expect(result.assessment).toBe("insufficient_data");
    expect(result.quality).toBe("insufficient");
    expect(result.warnings.join(" ")).toMatch(/opening and a closing/i);
  });

  it("treats small variances as noise rather than theft", () => {
    const result = computeFuelConsumption({
      distanceKm: 200,
      expectedMileageKmpl: 4,
      openingLitres: 100,
      closingLitres: 39,
    });

    // actual 61 L vs expected 50 L → 22% over, so this genuinely is excess.
    expect(result.assessment).toBe("excess_consumption");

    const small = computeFuelConsumption({
      distanceKm: 100,
      expectedMileageKmpl: 4,
      openingLitres: 50,
      closingLitres: 24.2,
    });
    // actual 25.8 vs expected 25 → 3.2% over: on target.
    expect(small.varianceLitres).toBe(0.8);
    expect(small.assessment).toBe("on_target");
  });

  it("flags under-consumption as a data quality issue", () => {
    const result = computeFuelConsumption({
      distanceKm: 400,
      expectedMileageKmpl: 4,
      openingLitres: 200,
      closingLitres: 150,
    });

    expect(result.varianceLitres).toBe(-50);
    expect(result.assessment).toBe("under_consumption");
    expect(result.warnings.join(" ")).toMatch(/less fuel was used than expected/i);
  });

  it("refuses an impossible negative actual consumption", () => {
    const result = computeFuelConsumption({
      distanceKm: 100,
      expectedMileageKmpl: 4,
      openingLitres: 20,
      closingLitres: 90,
    });

    expect(result.actualLitres).toBeNull();
    expect(result.assessment).toBe("insufficient_data");
    expect(result.warnings.join(" ")).toMatch(/closing fuel exceeds/i);
  });

  it("warns when a reading exceeds the recorded tank capacity", () => {
    const result = computeFuelConsumption({
      distanceKm: 100,
      expectedMileageKmpl: 4,
      openingLitres: 170,
      closingLitres: 120,
      tankCapacityLitres: 150,
    });

    expect(result.warnings.join(" ")).toMatch(/above the recorded tank capacity/i);
  });

  it("returns insufficient data when mileage is unknown", () => {
    const result = computeFuelConsumption({
      distanceKm: 100,
      expectedMileageKmpl: 0,
      openingLitres: 50,
      closingLitres: 25,
    });

    expect(result.expectedLitres).toBeNull();
    expect(result.assessment).toBe("insufficient_data");
  });

  it("does not divide by zero for a zero-distance period", () => {
    const result = computeFuelConsumption({
      distanceKm: 0,
      expectedMileageKmpl: 4,
      openingLitres: 100,
      closingLitres: 100,
    });

    expect(result.expectedLitres).toBeNull();
    expect(result.actualMileageKmpl).toBeNull();
    expect(result.assessment).toBe("insufficient_data");
  });
});
