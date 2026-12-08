/**
 * CSV import/export.
 *
 * Export is complete for outstanding lists and transactions. Import is limited
 * to contacts at this stage: it validates every row, reports problems per row,
 * and never writes a partly invalid file. Financial rows (payments) are
 * deliberately NOT importable yet — see docs/FINANCE.md.
 */

import { withUserContext } from "@/lib/db/connection";
import type { AppContext } from "@/lib/auth/context";
import { contactInputSchema } from "./schemas";
import type { ContactRole, OutstandingRow, Transaction } from "./types";
import type { Contact } from "./types";
import { audit, requireBrokerRow } from "./brokers";
import { mapContact } from "./map";
import { assertCanWrite } from "./access";

/** Parse CSV text into rows of strings. Handles quotes, commas and newlines in quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  const input = text.replace(/^\uFEFF/, "");

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (inQuotes) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') {
      inQuotes = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

function escapeCell(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return [headers, ...rows].map((row) => row.map(escapeCell).join(",")).join("\r\n");
}

export function outstandingToCsv(rows: OutstandingRow[], side: "receive" | "pay"): string {
  const headers =
    side === "receive"
      ? ["shipment_reference", "shipment_date", "dealer", "phone", "company", "agreed_paise", "received_paise", "outstanding_paise", "days_outstanding"]
      : ["shipment_reference", "shipment_date", "truck_owner", "phone", "company", "agreed_paise", "paid_paise", "outstanding_paise", "days_outstanding"];
  return toCsv(
    headers,
    rows.map((row) => [
      row.referenceNumber,
      row.shipmentDate,
      row.contactName,
      row.contactPhone,
      row.companyName ?? "",
      row.agreedPaise,
      row.settledPaise,
      row.outstandingPaise,
      row.daysOutstanding,
    ]),
  );
}

export function transactionsToCsv(rows: Transaction[]): string {
  return toCsv(
    [
      "transaction_id",
      "shipment_reference",
      "contact",
      "direction",
      "kind",
      "amount_paise",
      "payment_date",
      "method",
      "reference",
      "notes",
      "reversed",
    ],
    rows.map((row) => [
      row.id,
      row.shipmentReference,
      row.contactName,
      row.direction,
      row.kind,
      row.amountPaise,
      row.paymentDate,
      row.paymentMethod ?? "",
      row.referenceNumber ?? "",
      row.notes ?? "",
      row.isReversed ? "yes" : "no",
    ]),
  );
}

export interface ImportRowResult {
  row: number;
  status: "created" | "duplicate" | "invalid";
  name: string;
  phone: string;
  message?: string;
  contactId?: string;
}

export interface ContactImportResult {
  dryRun: boolean;
  total: number;
  created: number;
  duplicates: number;
  invalid: number;
  rows: ImportRowResult[];
}

const HEADER_ALIASES: Record<string, string> = {
  name: "name",
  contact_name: "name",
  dealer: "name",
  party_name: "name",
  phone: "phone",
  mobile: "phone",
  phone_number: "phone",
  company: "company",
  company_name: "company",
  address: "address",
  role: "roles",
  roles: "roles",
};

/**
 * Import contacts from CSV columns: name, phone, company, address, roles.
 * roles is "dealer", "truck_owner" or "dealer|truck_owner" (also "both").
 * Rows that are invalid or duplicate a phone number already in this business
 * are reported and skipped; nothing is imported silently.
 */
export async function importContactsCsv(
  ctx: AppContext,
  csvText: string,
  options: { dryRun?: boolean } = {},
): Promise<ContactImportResult> {
  if (!(options.dryRun ?? true)) assertCanWrite(ctx);
  const rows = parseCsv(csvText);
  if (rows.length < 2) throw new Error("The file needs a header row and at least one contact row.");

  const header = rows[0].map((cell, index) => HEADER_ALIASES[cell.trim().toLowerCase()] ?? String(index));
  const indexOf = (name: string) => header.indexOf(name);
  for (const required of ["name", "phone"]) {
    if (indexOf(required) === -1) throw new Error(`The file is missing the "${required}" column.`);
  }

  const results: ImportRowResult[] = [];
  const seenPhones = new Set<string>();
  const dryRun = options.dryRun ?? true;

  return withUserContext(ctx.userId, async (sql) => {
    if (!dryRun) await requireBrokerRow(sql, ctx.orgId);

    const existing = await sql.query<{ id: string; phone_normalized: string | null; name: string }>(
      `select id, phone_normalized, name from contacts where broker_id = $1`,
      [ctx.orgId],
    );
    const knownPhones = new Map<string, string>();
    for (const row of existing.rows) {
      if (row.phone_normalized) knownPhones.set(row.phone_normalized, String(row.id));
    }

    for (let i = 1; i < rows.length; i += 1) {
      const cells = rows[i];
      const name = (cells[indexOf("name")] ?? "").trim();
      const phone = (cells[indexOf("phone")] ?? "").trim();
      const company = indexOf("company") >= 0 ? (cells[indexOf("company")] ?? "").trim() : "";
      const address = indexOf("address") >= 0 ? (cells[indexOf("address")] ?? "").trim() : "";
      const roleText = indexOf("roles") >= 0 ? (cells[indexOf("roles")] ?? "").trim().toLowerCase() : "dealer";

      const normalized = phone.replace(/\D/g, "").slice(-10);
      if (knownPhones.has(normalized)) {
        results.push({
          row: i + 1,
          status: "duplicate",
          name,
          phone,
          message: "A contact with this phone number already exists.",
          contactId: knownPhones.get(normalized),
        });
        continue;
      }
      if (seenPhones.has(normalized)) {
        results.push({
          row: i + 1,
          status: "duplicate",
          name,
          phone,
          message: "The same phone number appears more than once in this file.",
        });
        continue;
      }

      let roles: ContactRole[];
      if (roleText === "both" || roleText.includes("|") || roleText.includes(",")) {
        roles = ["dealer", "truck_owner"];
      } else if (roleText === "truck_owner" || roleText === "truck owner" || roleText === "owner") {
        roles = ["truck_owner"];
      } else {
        roles = ["dealer"];
      }

      const parsed = contactInputSchema.safeParse({
        name,
        phone,
        companyName: company || null,
        address: address || null,
        roles,
      });
      if (!parsed.success) {
        results.push({
          row: i + 1,
          status: "invalid",
          name,
          phone,
          message: parsed.error.issues[0]?.message ?? "Invalid row.",
        });
        continue;
      }

      seenPhones.add(normalized);
      if (dryRun) {
        results.push({ row: i + 1, status: "created", name, phone });
        continue;
      }

      try {
        const inserted = await sql.query(
          `insert into contacts (broker_id, name, phone, company_name, address, roles)
           values ($1, $2, $3, $4, $5, $6::contact_role[]) returning *`,
          [
            ctx.orgId,
            parsed.data.name,
            parsed.data.phone,
            parsed.data.companyName ?? null,
            parsed.data.address ?? null,
            `{${parsed.data.roles.join(",")}}`,
          ],
        );
        const contact = mapContact(inserted.rows[0]) as Contact;
        knownPhones.set(normalized, contact.id);
        results.push({ row: i + 1, status: "created", name, phone, contactId: contact.id });
      } catch (error) {
        results.push({
          row: i + 1,
          status: "invalid",
          name,
          phone,
          message: (error as Error).message,
        });
      }
    }

    if (!dryRun) {
      await audit(sql, ctx, "contacts.imported", "contact", null, {
        created: results.filter((r) => r.status === "created").length,
        duplicates: results.filter((r) => r.status === "duplicate").length,
        invalid: results.filter((r) => r.status === "invalid").length,
      });
    }

    return {
      dryRun,
      total: results.length,
      created: results.filter((r) => r.status === "created").length,
      duplicates: results.filter((r) => r.status === "duplicate").length,
      invalid: results.filter((r) => r.status === "invalid").length,
      rows: results,
    };
  });
}
