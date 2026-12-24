/** CSV and trip row text for the download buttons. Works in the browser and on the server. */

import type { Language } from "./translations";
import { word } from "./words";
import { tripProfitPaise } from "./amount";
import type { ReturnLoad, ShipmentStatus } from "./types";

export interface TripExportRow {
  referenceNumber: string;
  shipmentDate: string;
  dealerName: string;
  truckOwnerName: string;
  truckRegistration: string;
  goodsDescription: string | null;
  loadingLocation: string | null;
  deliveryLocation: string | null;
  dealerFreightPaise: number;
  truckOwnerFreightPaise: number;
  dieselPaise: number | null;
  status: ShipmentStatus;
  returnLoad: ReturnLoad | null;
}

export interface MonthSummaryCsv {
  monthLabel: string;
  moneyInPaise: number;
  moneyOutPaise: number;
  receivablePaise: number;
  payablePaise: number;
  netPaise: number;
  dieselPaise: number;
  trips: TripExportRow[];
}

/** Rupees as a plain number, e.g. 15000 or 1500.5. Empty for no value. */
export function rupeesPlain(paise: number | null | undefined): string {
  if (paise == null) return "";
  return String(paise / 100);
}

function escapeCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsvText(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map((row) => row.map(escapeCell).join(",")).join("\r\n");
}

export function tripCsvHeaders(lang: Language): string[] {
  return [
    word("date", lang),
    word("col_reference", lang),
    word("col_dealer", lang),
    word("col_truck_owner", lang),
    word("col_truck_number", lang),
    word("col_goods", lang),
    word("col_from", lang),
    word("col_to", lang),
    word("col_dealer_freight", lang),
    word("col_owner_freight", lang),
    word("diesel_word", lang),
    word("trip_profit", lang),
    word("status", lang),
    word("return_load", lang),
  ];
}

export function tripCsvRow(t: TripExportRow, lang: Language): string[] {
  const profit = tripProfitPaise(t);
  return [
    t.shipmentDate,
    t.referenceNumber,
    t.dealerName,
    t.truckOwnerName,
    t.truckRegistration,
    t.goodsDescription ?? "",
    t.loadingLocation ?? "",
    t.deliveryLocation ?? "",
    rupeesPlain(t.dealerFreightPaise),
    rupeesPlain(t.truckOwnerFreightPaise),
    rupeesPlain(t.dieselPaise),
    profit == null ? "" : rupeesPlain(profit),
    word(`st_${t.status}`, lang),
    t.returnLoad ? word(t.returnLoad === "booked" ? "return_load_booked" : "return_load_empty", lang) : "",
  ];
}

/** Trips currently shown on the Shipments page. */
export function tripsToCsv(items: TripExportRow[], lang: Language): string {
  return toCsvText(
    tripCsvHeaders(lang),
    items.map((item) => tripCsvRow(item, lang)),
  );
}

/** Current month summary plus the month's trip list. */
export function summaryToCsv(data: MonthSummaryCsv, lang: Language, orgName: string): string {
  const lines: unknown[][] = [
    [word("nav_summary", lang), data.monthLabel],
    [word("company", lang), orgName],
    [word("money_in_month", lang), rupeesPlain(data.moneyInPaise)],
    [word("money_out_month", lang), rupeesPlain(data.moneyOutPaise)],
    [word("to_receive", lang), rupeesPlain(data.receivablePaise)],
    [word("to_pay", lang), rupeesPlain(data.payablePaise)],
    [word("net_position", lang), rupeesPlain(data.netPaise)],
    [word("diesel_this_month", lang), rupeesPlain(data.dieselPaise)],
    [],
    tripCsvHeaders(lang),
    ...data.trips.map((trip) => tripCsvRow(trip, lang)),
  ];
  return lines.map((row) => row.map(escapeCell).join(",")).join("\r\n");
}
