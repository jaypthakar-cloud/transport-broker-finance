/**
 * Labels and small helpers shared by the finance screens.
 *
 * Every user-facing string for the finance product lives here in simple
 * English. Adding Hindi or Gujarati later means translating this file, not
 * editing each page.
 */

import { formatPaise } from "./money";
import type { ShipmentStatus } from "./types";

export interface NavItem {
  href: string;
  label: string;
  /** Short label for the phone bottom bar. */
  short: string;
}

/** Five items. Trucks and owners are tools; money is the daily task. */
export const FINANCE_NAV: NavItem[] = [
  { href: "/finance", label: "Home", short: "Home" },
  { href: "/finance/shipments", label: "Shipments", short: "Shipments" },
  { href: "/finance/money", label: "Money", short: "Money" },
  { href: "/finance/trucks", label: "Trucks", short: "Trucks" },
  { href: "/finance/owners", label: "Truck owners", short: "Owners" },
];

/** Rupees for display. Amounts from the backend are always integer paise. */
export function formatMoney(paise: number, options: { decimals?: boolean } = {}): string {
  return formatPaise(paise, { decimals: options.decimals ?? false });
}

export const SHIPMENT_STATUS_LABELS: Record<ShipmentStatus, string> = {
  draft: "Draft",
  in_transit: "On the way",
  delivered: "Delivered",
  completed: "Completed",
  cancelled: "Cancelled",
};

export type StatusTone = "gray" | "blue" | "green" | "amber" | "red";

export const SHIPMENT_STATUS_TONES: Record<ShipmentStatus, StatusTone> = {
  draft: "gray",
  in_transit: "blue",
  delivered: "amber",
  completed: "green",
  cancelled: "gray",
};

/** Safe for API values typed as a plain string. */
export function statusLabel(status: string): string {
  return SHIPMENT_STATUS_LABELS[status as ShipmentStatus] ?? status;
}

export function statusTone(status: string): StatusTone {
  return SHIPMENT_STATUS_TONES[status as ShipmentStatus] ?? "gray";
}
