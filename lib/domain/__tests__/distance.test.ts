import { describe, expect, it } from "vitest";
import { computeTrackDistance, distanceFromOdometer, isValidCoordinate } from "../distance";

const t = (minutes: number) => new Date(Date.UTC(2026, 0, 1, 6, minutes));

describe("computeTrackDistance", () => {
  it("sums a clean route", () => {
    const result = computeTrackDistance([
      { lat: 22.3072, lng: 73.1812, recordedAt: t(0) },
      { lat: 22.3172, lng: 73.1812, recordedAt: t(5) }, // ~1.11 km north
      { lat: 22.3272, lng: 73.1812, recordedAt: t(10) },
    ]);

    expect(result.distanceKm).toBeGreaterThan(2.1);
    expect(result.distanceKm).toBeLessThan(2.3);
    expect(result.acceptedSegments).toBe(2);
    expect(result.lowConfidence).toBe(false);
  });

  it("ignores duplicate timestamps and repeated coordinates", () => {
    const result = computeTrackDistance([
      { lat: 22.3072, lng: 73.1812, recordedAt: t(0) },
      { lat: 22.3072, lng: 73.1812, recordedAt: t(0) },
      { lat: 22.3072, lng: 73.1812, recordedAt: t(1) },
      { lat: 22.3172, lng: 73.1812, recordedAt: t(6) },
    ]);

    expect(result.rejected.duplicate).toBeGreaterThan(0);
    expect(result.acceptedSegments).toBe(1);
    expect(result.distanceKm).toBeLessThan(1.2);
  });

  it("rejects an impossible GPS jump instead of inventing distance", () => {
    const result = computeTrackDistance([
      { lat: 22.3072, lng: 73.1812, recordedAt: t(0) },
      // 400 km away one minute later — a device fault, not travel.
      { lat: 26.9124, lng: 75.7873, recordedAt: t(1) },
    ]);

    expect(result.rejected.jump).toBe(1);
    expect(result.distanceKm).toBe(0);
    expect(result.lowConfidence).toBe(true);
  });

  it("does not count the straight line across a long device gap", () => {
    const result = computeTrackDistance([
      { lat: 22.3072, lng: 73.1812, recordedAt: t(0) },
      { lat: 22.3572, lng: 73.1812, recordedAt: new Date(t(0).getTime() + 10 * 3_600_000) },
    ]);

    expect(result.rejected.gap).toBe(1);
    expect(result.distanceKm).toBe(0);
  });

  it("drops invalid coordinates", () => {
    const result = computeTrackDistance([
      { lat: 0, lng: 0, recordedAt: t(0) },
      { lat: 200, lng: 73.1812, recordedAt: t(1) },
      { lat: 22.3072, lng: 73.1812, recordedAt: t(2) },
    ]);

    expect(result.rejected.invalid).toBe(2);
    expect(result.acceptedSegments).toBe(0);
  });

  it("handles unsorted input", () => {
    const result = computeTrackDistance([
      { lat: 22.3272, lng: 73.1812, recordedAt: t(10) },
      { lat: 22.3072, lng: 73.1812, recordedAt: t(0) },
      { lat: 22.3172, lng: 73.1812, recordedAt: t(5) },
    ]);

    expect(result.acceptedSegments).toBe(2);
    expect(result.distanceKm).toBeGreaterThan(2.1);
  });
});

describe("distanceFromOdometer", () => {
  it("prefers odometer deltas when available", () => {
    expect(distanceFromOdometer(120_000, 120_340.5)).toBe(340.5);
  });

  it("returns null for a reset or missing reading", () => {
    expect(distanceFromOdometer(120_000, 119_000)).toBeNull();
    expect(distanceFromOdometer(null, 120_000)).toBeNull();
  });
});

describe("isValidCoordinate", () => {
  it("rejects the null island and out-of-range values", () => {
    expect(isValidCoordinate(0, 0)).toBe(false);
    expect(isValidCoordinate(91, 10)).toBe(false);
    expect(isValidCoordinate(22.3, 73.1)).toBe(true);
  });
});
