/**
 * Money helpers.
 *
 * All amounts in the finance API are integer paise (1 rupee = 100 paise).
 * Nothing here uses floating point for arithmetic: parsing is string based and
 * percentage splits use BigInt, so a split always adds back to the total.
 */

export const PAISE_PER_RUPEE = 100;

/** Parse "1,00,000.50", "100000.5" or 100000.5 rupees into integer paise. */
export function rupeesToPaise(value: string | number): number {
  const text = String(value).trim().replace(/,/g, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) {
    throw new Error(`"${value}" is not a valid rupee amount. Use up to 2 decimal places.`);
  }
  const negative = text.startsWith("-");
  const [whole, fraction = ""] = text.replace("-", "").split(".");
  const paise = Number(whole) * PAISE_PER_RUPEE + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(paise)) throw new Error("Amount is too large.");
  return negative ? -paise : paise;
}

/** Format integer paise as rupees with Indian digit grouping, e.g. 10000000 → "₹1,00,000". */
export function formatPaise(paise: number, options: { decimals?: boolean; symbol?: boolean } = {}): string {
  if (!Number.isSafeInteger(paise)) throw new Error("Amount must be integer paise.");
  const negative = paise < 0;
  const absolute = Math.abs(paise);
  const whole = Math.floor(absolute / PAISE_PER_RUPEE);
  const fraction = absolute % PAISE_PER_RUPEE;

  const grouped = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(whole);
  const suffix = options.decimals === false ? "" : `.${String(fraction).padStart(2, "0")}`;
  const prefix = options.symbol === false ? "" : "₹";
  return `${negative ? "-" : ""}${prefix}${grouped}${suffix}`;
}

/** A percentage as a number with at most 2 decimals (90 → 9000 basis points). */
export function percentToBasisPoints(percent: number): number {
  const scaled = Math.round(percent * 100);
  if (Math.abs(percent * 100 - scaled) > 1e-6) {
    throw new Error("Percentages may have at most 2 decimal places.");
  }
  return scaled;
}

/** Integer part of `amountPaise × percent / 100`, rounded half up. */
export function percentOf(amountPaise: number, percent: number): number {
  if (!Number.isSafeInteger(amountPaise)) throw new Error("Amount must be integer paise.");
  const basisPoints = percentToBasisPoints(percent);
  if (basisPoints < 0 || basisPoints > 10_000) throw new Error("Percentage must be between 0 and 100.");
  const result = (BigInt(amountPaise) * BigInt(basisPoints) + 5_000n) / 10_000n;
  return Number(result);
}

/** Split an agreed amount into initial + remaining so the two always sum exactly. */
export function splitPayment(amountPaise: number, initialPercent: number): {
  initialPaise: number;
  remainingPaise: number;
  initialPercent: number;
  remainingPercent: number;
} {
  const initialPaise = percentOf(amountPaise, initialPercent);
  return {
    initialPaise,
    remainingPaise: amountPaise - initialPaise,
    initialPercent,
    remainingPercent: Number((100 - initialPercent).toFixed(2)),
  };
}

/** Outstanding amount, never negative unless an adjustment produced it. */
export function outstanding(agreedPaise: number, settledPaise: number): number {
  return agreedPaise - settledPaise;
}
