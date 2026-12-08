/**
 * Distance computation from raw GPS pings.
 *
 * Real truck telemetry is messy: repeated pings, pings taken while a truck sits
 * under a shed, impossible jumps when a device reconnects after hours offline.
 * Naively summing every consecutive pair produces fantasy distances, so this
 * module filters before it measures.
 */

import { haversineKm, round2 } from "./units";

export interface TrackPoint {
  lat: number;
  lng: number;
  recordedAt: Date | string;
  speedKmh?: number | null;
}

export interface DistanceOptions {
  /** A segment implying more than this speed is treated as GPS noise. */
  maxSpeedKmh?: number;
  /** Segments shorter than this are treated as standing still. */
  minSegmentMeters?: number;
  /** A gap larger than this is not counted (device offline, vehicle transported). */
  maxGapHours?: number;
}

export interface DistanceResult {
  distanceKm: number;
  acceptedSegments: number;
  rejected: {
    duplicate: number;
    invalid: number;
    jump: number;
    gap: number;
  };
  /** True when the track had too little usable data to be called reliable. */
  lowConfidence: boolean;
}

const DEFAULT_OPTIONS: Required<DistanceOptions> = {
  maxSpeedKmh: 140,
  minSegmentMeters: 5,
  maxGapHours: 6,
};

function toDate(value: Date | string): Date | null {
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function isValidCoordinate(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(lat === 0 && lng === 0)
  );
}

/** Sorts, de-duplicates and drops unusable points before distance is summed. */
export function computeTrackDistance(
  points: TrackPoint[],
  options: DistanceOptions = {},
): DistanceResult {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const rejected = { duplicate: 0, invalid: 0, jump: 0, gap: 0 };

  const cleaned = points
    .map((p) => {
      const at = toDate(p.recordedAt);
      if (!at || !isValidCoordinate(p.lat, p.lng)) return null;
      return { ...p, atMs: at.getTime() };
    })
    .filter((p): p is TrackPoint & { atMs: number } => p !== null);

  rejected.invalid = points.length - cleaned.length;
  cleaned.sort((a, b) => a.atMs - b.atMs);

  let distanceKm = 0;
  let acceptedSegments = 0;
  let previous: (TrackPoint & { atMs: number }) | null = null;

  for (const point of cleaned) {
    if (previous) {
      const sameTimestamp = point.atMs === previous.atMs;
      const sameSpot = point.lat === previous.lat && point.lng === previous.lng;
      if (sameTimestamp) {
        rejected.duplicate += 1;
        continue;
      }
      if (sameSpot) {
        rejected.duplicate += 1;
        previous = point;
        continue;
      }

      const segmentKm = haversineKm(previous, point);
      const hours = (point.atMs - previous.atMs) / 3_600_000;
      const impliedSpeed = hours > 0 ? segmentKm / hours : Infinity;

      if (hours > opts.maxGapHours) {
        // Device was offline or the truck was moved by other means; the
        // straight-line jump across the gap is not road distance.
        rejected.gap += 1;
      } else if (impliedSpeed > opts.maxSpeedKmh) {
        rejected.jump += 1;
      } else if (segmentKm * 1000 >= opts.minSegmentMeters) {
        distanceKm += segmentKm;
        acceptedSegments += 1;
      }
    }
    previous = point;
  }

  return {
    distanceKm: round2(distanceKm),
    acceptedSegments,
    rejected,
    lowConfidence: cleaned.length < 2 || acceptedSegments === 0,
  };
}

/**
 * Distance from odometer readings. Preferred when hardware provides it: it is
 * immune to GPS noise. Returns null when the readings are inconsistent.
 */
export function distanceFromOdometer(
  firstKm: number | null | undefined,
  lastKm: number | null | undefined,
): number | null {
  if (typeof firstKm !== "number" || typeof lastKm !== "number") return null;
  if (!Number.isFinite(firstKm) || !Number.isFinite(lastKm)) return null;
  if (lastKm < firstKm) return null;
  return round2(lastKm - firstKm);
}
