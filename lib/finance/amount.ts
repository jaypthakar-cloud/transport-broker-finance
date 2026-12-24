/** Rupee amounts for every screen. Safe on the server and in the browser. */

import { formatPaise } from "./money";

/** Thousands separated rupees without the symbol, e.g. 15,000. */
export function money(paise: number): string {
  return formatPaise(Math.abs(paise), { decimals: false, symbol: false });
}

/** Rupees with the symbol, and a minus sign when the number is below zero. */
export function signedMoney(paise: number): string {
  return formatPaise(paise, { decimals: false });
}

/**
 * Trip profit: dealer freight minus owner freight minus diesel.
 * A missing owner freight or missing diesel counts as 0. Returns null until
 * dealer freight has a number, so the row shows no profit for an empty trip.
 */
export function tripProfitPaise(trip: {
  dealerFreightPaise: number | null | undefined;
  truckOwnerFreightPaise?: number | null;
  dieselPaise?: number | null;
}): number | null {
  const dealer = trip.dealerFreightPaise;
  if (dealer == null || dealer <= 0) return null;
  return dealer - (trip.truckOwnerFreightPaise ?? 0) - (trip.dieselPaise ?? 0);
}
