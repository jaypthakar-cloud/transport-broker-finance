import { describe, expect, it } from "vitest";
import { formatPaise, percentOf, rupeesToPaise, splitPayment } from "../money";

describe("money", () => {
  it("parses rupee input without floating point drift", () => {
    expect(rupeesToPaise("1,00,000")).toBe(10_000_000);
    expect(rupeesToPaise("100000.50")).toBe(10_000_050);
    expect(rupeesToPaise("0.01")).toBe(1);
    expect(rupeesToPaise(72000)).toBe(7_200_000);
    expect(() => rupeesToPaise("12.345")).toThrow();
    expect(() => rupeesToPaise("abc")).toThrow();
  });

  it("formats paise as Indian rupees", () => {
    expect(formatPaise(10_000_000)).toBe("₹1,00,000.00");
    expect(formatPaise(7_200_000, { decimals: false })).toBe("₹72,000");
  });

  it("splits 90 / 10 without losing a paisa", () => {
    const split = splitPayment(10_000_000, 90);
    expect(split.initialPaise).toBe(9_000_000);
    expect(split.remainingPaise).toBe(1_000_000);
    expect(split.initialPaise + split.remainingPaise).toBe(10_000_000);
  });

  it("rounds a split and keeps the total exact for awkward amounts", () => {
    const split = splitPayment(100, 33.33);
    expect(split.initialPaise).toBe(33);
    expect(split.remainingPaise).toBe(67);
    expect(percentOf(3, 33.33)).toBe(1);
  });

  it("rejects percentages outside 0–100 and excessive decimals", () => {
    expect(() => percentOf(1000, 101)).toThrow();
    expect(() => percentOf(1000, 33.333)).toThrow();
  });
});
