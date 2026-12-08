import { describe, expect, it } from "vitest";
import { IST_OFFSET_MINUTES, periodRange, previousPeriod, recentPeriods } from "../periods";

// 2026-01-15T18:30:00Z is midnight on 16 Jan in India (UTC+5:30).
const anchor = new Date("2026-01-15T18:30:00.000Z");

describe("periodRange", () => {
  it("starts the Indian day at 18:30 UTC the previous evening", () => {
    const range = periodRange("day", anchor);
    expect(range.start.toISOString()).toBe("2026-01-15T18:30:00.000Z");
    expect(range.end.toISOString()).toBe("2026-01-16T18:30:00.000Z");
    expect(IST_OFFSET_MINUTES).toBe(330);
  });

  it("starts the week on Monday in Indian time", () => {
    // 16 Jan 2026 is a Friday; the Monday of that week is 12 Jan.
    const range = periodRange("week", anchor);
    expect(range.start.toISOString()).toBe("2026-01-11T18:30:00.000Z");
    expect(range.end.toISOString()).toBe("2026-01-18T18:30:00.000Z");
  });

  it("starts the month on the 1st in Indian time", () => {
    const range = periodRange("month", anchor);
    expect(range.start.toISOString()).toBe("2025-12-31T18:30:00.000Z");
    expect(range.end.toISOString()).toBe("2026-01-31T18:30:00.000Z");
  });
});

describe("previousPeriod", () => {
  it("returns the day before", () => {
    const prev = previousPeriod("day", anchor);
    expect(prev.start.toISOString()).toBe("2026-01-14T18:30:00.000Z");
    expect(prev.end.toISOString()).toBe("2026-01-15T18:30:00.000Z");
  });

  it("handles a month boundary", () => {
    const prev = previousPeriod("month", new Date("2026-03-01T00:00:00.000Z"));
    expect(prev.start.toISOString()).toBe("2026-01-31T18:30:00.000Z");
  });
});

describe("recentPeriods", () => {
  it("returns consecutive periods, oldest first", () => {
    const ranges = recentPeriods("day", anchor, 7);
    expect(ranges).toHaveLength(7);
    expect(ranges[6].start.toISOString()).toBe("2026-01-15T18:30:00.000Z");
    expect(ranges[0].start.toISOString()).toBe("2026-01-09T18:30:00.000Z");
  });
});
