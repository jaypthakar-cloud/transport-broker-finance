import { describe, expect, it } from "vitest";
import {
  detectDeviceDisconnection,
  detectErraticFluctuation,
  detectExcessConsumption,
  detectMileageDeviation,
  detectStationaryFuelLoss,
  detectSuddenFuelDrop,
} from "../anomalies";

const base = new Date(Date.UTC(2026, 0, 15, 6, 0, 0));
const at = (minutes: number) => new Date(base.getTime() + minutes * 60_000);

describe("detectSuddenFuelDrop", () => {
  it("detects a large drop inside a short window", () => {
    const found = detectSuddenFuelDrop("v1", [
      { litres: 180, recordedAt: at(0) },
      { litres: 150, recordedAt: at(10) },
    ], { tankCapacityLitres: 300 });

    expect(found).toHaveLength(1);
    expect(found[0].category).toBe("fuel_level_drop");
    expect(found[0].difference).toBe(-30);
    expect(found[0].severity).toBe("high");
  });

  it("ignores a gradual decrease spread over a day of driving", () => {
    const found = detectSuddenFuelDrop("v1", [
      { litres: 180, recordedAt: at(0) },
      { litres: 150, recordedAt: at(600) },
    ], { tankCapacityLitres: 300 });

    expect(found).toHaveLength(0);
  });

  it("never repeats the same alert for the same pair of readings", () => {
    const readings = [
      { litres: 180, recordedAt: at(0) },
      { litres: 150, recordedAt: at(10) },
    ];
    const first = detectSuddenFuelDrop("v1", readings);
    const second = detectSuddenFuelDrop("v1", readings);
    expect(first[0].dedupeKey).toBe(second[0].dedupeKey);
  });
});

describe("detectStationaryFuelLoss", () => {
  it("flags fuel lost while stationary", () => {
    const found = detectStationaryFuelLoss("v1", [
      { litres: 120, recordedAt: at(0), stationary: true },
      { litres: 100, recordedAt: at(60), stationary: true },
    ]);

    expect(found).toHaveLength(1);
    expect(found[0].category).toBe("stationary_fuel_loss");
  });

  it("ignores movement that consumes fuel normally", () => {
    const found = detectStationaryFuelLoss("v1", [
      { litres: 120, recordedAt: at(0), stationary: false },
      { litres: 100, recordedAt: at(60), stationary: false },
    ]);
    expect(found).toHaveLength(0);
  });

  it("skips the rule when GPS cannot say whether the truck was moving", () => {
    const found = detectStationaryFuelLoss("v1", [
      { litres: 120, recordedAt: at(0), stationary: null },
      { litres: 100, recordedAt: at(60), stationary: null },
    ]);
    expect(found).toHaveLength(0);
  });
});

describe("detectExcessConsumption", () => {
  it("raises an alert only when both litre and percent thresholds are crossed", () => {
    expect(
      detectExcessConsumption("v1", [
        { label: "2026-01-15", periodStart: at(0), expectedLitres: 100, actualLitres: 130, varianceLitres: 30, variancePercent: 30 },
      ]),
    ).toHaveLength(1);

    expect(
      detectExcessConsumption("v1", [
        { label: "2026-01-16", periodStart: at(0), expectedLitres: 100, actualLitres: 104, varianceLitres: 4, variancePercent: 4 },
      ]),
    ).toHaveLength(0);
  });
});

describe("detectDeviceDisconnection", () => {
  it("flags a GPS device silent beyond the threshold", () => {
    const result = detectDeviceDisconnection({
      vehicleId: "v1",
      deviceType: "gps",
      lastSeenAt: new Date(base.getTime() - 8 * 3_600_000),
      now: base,
    });

    expect(result?.category).toBe("gps_disconnected");
    expect(result?.observedValue).toBe(8);
  });

  it("returns null for a recently seen device", () => {
    expect(
      detectDeviceDisconnection({
        vehicleId: "v1",
        deviceType: "gps",
        lastSeenAt: new Date(base.getTime() - 60_000),
        now: base,
      }),
    ).toBeNull();
  });
});

describe("detectMileageDeviation", () => {
  it("flags mileage materially worse than expected", () => {
    const result = detectMileageDeviation({
      vehicleId: "v1",
      periodLabel: "2026-01-15",
      periodStart: at(0),
      distanceKm: 400,
      actualMileageKmpl: 2.8,
      expectedMileageKmpl: 4,
    });

    expect(result?.category).toBe("mileage_deviation");
    expect(result?.severity).toBe("high");
  });

  it("stays quiet on short distances and acceptable mileage", () => {
    expect(
      detectMileageDeviation({
        vehicleId: "v1",
        periodLabel: "2026-01-15",
        periodStart: at(0),
        distanceKm: 20,
        actualMileageKmpl: 2.8,
        expectedMileageKmpl: 4,
      }),
    ).toBeNull();

    expect(
      detectMileageDeviation({
        vehicleId: "v1",
        periodLabel: "2026-01-15",
        periodStart: at(0),
        distanceKm: 400,
        actualMileageKmpl: 3.9,
        expectedMileageKmpl: 4,
      }),
    ).toBeNull();
  });
});

describe("detectErraticFluctuation", () => {
  it("detects a sensor oscillation pattern", () => {
    const readings = [
      { litres: 100, recordedAt: at(0) },
      { litres: 110, recordedAt: at(10) },
      { litres: 98, recordedAt: at(20) },
      { litres: 112, recordedAt: at(30) },
      { litres: 101, recordedAt: at(40) },
    ];
    const found = detectErraticFluctuation("v1", readings);
    expect(found.length).toBeGreaterThanOrEqual(1);
    expect(found[0].category).toBe("erratic_fuel_fluctuation");
  });

  it("does not flag a steady decline", () => {
    const readings = [
      { litres: 200, recordedAt: at(0) },
      { litres: 190, recordedAt: at(10) },
      { litres: 180, recordedAt: at(20) },
      { litres: 170, recordedAt: at(30) },
    ];
    expect(detectErraticFluctuation("v1", readings)).toHaveLength(0);
  });
});
