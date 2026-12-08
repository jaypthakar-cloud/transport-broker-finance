/**
 * Period boundaries for trip / daily / weekly / monthly analysis.
 *
 * India is UTC+05:30 with no daylight saving, so a fixed offset is exact and
 * avoids pulling in a timezone database.
 */

import type { PeriodType } from "./types";

export const IST_OFFSET_MINUTES = 330;

export interface PeriodRange {
  start: Date;
  end: Date;
}

function shift(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60_000);
}

/** Start of the local day/week/month containing `anchor`, expressed in UTC. */
export function periodRange(
  type: Exclude<PeriodType, "trip">,
  anchor: Date,
  offsetMinutes = IST_OFFSET_MINUTES,
): PeriodRange {
  const local = shift(anchor, offsetMinutes);
  const y = local.getUTCFullYear();
  const m = local.getUTCMonth();
  const d = local.getUTCDate();

  let startLocal: Date;
  if (type === "day") {
    startLocal = new Date(Date.UTC(y, m, d));
  } else if (type === "week") {
    const dow = local.getUTCDay(); // 0 = Sunday
    const mondayOffset = (dow + 6) % 7;
    startLocal = new Date(Date.UTC(y, m, d - mondayOffset));
  } else {
    startLocal = new Date(Date.UTC(y, m, 1));
  }

  let endLocal: Date;
  if (type === "day") endLocal = new Date(startLocal.getTime() + 24 * 3_600_000);
  else if (type === "week") endLocal = new Date(startLocal.getTime() + 7 * 24 * 3_600_000);
  else endLocal = new Date(Date.UTC(startLocal.getUTCFullYear(), startLocal.getUTCMonth() + 1, 1));

  return { start: shift(startLocal, -offsetMinutes), end: shift(endLocal, -offsetMinutes) };
}

export function previousPeriod(type: Exclude<PeriodType, "trip">, anchor: Date): PeriodRange {
  const current = periodRange(type, anchor);
  const before = new Date(current.start.getTime() - 1_000);
  return periodRange(type, before);
}

/** The last `count` periods of `type`, oldest first, ending with the one containing `anchor`. */
export function recentPeriods(
  type: Exclude<PeriodType, "trip">,
  anchor: Date,
  count: number,
): PeriodRange[] {
  const ranges: PeriodRange[] = [];
  let cursor = anchor;
  for (let i = 0; i < count; i += 1) {
    const range = periodRange(type, cursor);
    ranges.unshift(range);
    cursor = new Date(range.start.getTime() - 1_000);
  }
  return ranges;
}
