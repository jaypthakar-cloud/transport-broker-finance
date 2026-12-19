/** Helpers shared by server actions: form parsing, friendly error text. */

import { ZodError } from "zod";
import { PermissionError } from "@/lib/auth/context";
import { ForbiddenError } from "@/lib/services/errors";
import { createTranslator, en, type Language } from "@/lib/finance/translations";

/** Turn service, validation and database errors into a message in the chosen language. */
export function messageFor(error: unknown, lang: Language = "en"): string {
  const { t } = createTranslator(lang);
  if (error instanceof ZodError) return t("check_values");
  if (error instanceof PermissionError || error instanceof ForbiddenError) {
    const raw = error.message;
    if (/only (the )?(organisation|organization) owner/i.test(raw)) return t("owner_only");
    return t("no_write");
  }
  if (error instanceof Error) {
    const raw = error.message;
    if (raw in en) return t(raw);
    if (/business setup is not complete/i.test(raw)) return t("setup_incomplete");
    if (/truck is used by a shipment/i.test(raw)) return t("truck_owner_locked");
    if (/only (the )?(organisation|organization) owner/i.test(raw)) return t("owner_only");
    if (/role is read-only/i.test(raw) || /does not allow this change/i.test(raw)) return t("no_write");
    if (/only the owner can change the business name/i.test(raw)) return t("owner_business_only");
    if (/already has access to your organisation/i.test(raw)) return t("access_already_member");
    if (/already belongs to another organisation/i.test(raw)) return t("access_other_org");
    if (/staff accounts can only be added/i.test(raw)) return t("access_staff_disabled");
    if (/Enter a name between 2 and 160 characters/i.test(raw)) return t("access_name_invalid");
    if (/Enter a valid email address/i.test(raw)) return t("access_email_invalid");
    if (/Choose a password between 8 and 200 characters/i.test(raw)) return t("access_password_invalid");
    if (/Staff member not found/i.test(raw)) return t("staff_missing");
    if (/Expense not found/i.test(raw)) return t("expense_missing");
    if (/Choose an expense category/i.test(raw)) return t("expense_category_missing");
    if (/Choose the date of the expense/i.test(raw)) return t("expense_date_missing");
    if (/Enter the amount in rupees/i.test(raw)) return t("error_amount");
    if (/A shipment with this reference number already exists/i.test(raw)) return t("duplicate_reference");
    if (/A truck with this registration number already exists/i.test(raw)) return t("duplicate_truck");
    if (/delivery date cannot be before/i.test(raw)) return t("bad_date_order");
    if (/A reversal cannot be reversed/i.test(raw)) return t("reversal_not_allowed");
    if (/already been reversed/i.test(raw)) return t("already reversed");
    if (/cannot record a payment on a cancelled shipment/i.test(raw)) return t("payment cancelled");
    if (/cancelled shipment/i.test(raw)) return t("payment cancelled");
    if (/\(Transaction|Shipment\) not found|Shipment not found/i.test(raw)) return t("trip_missing");
    if (/not found/i.test(raw)) return t("record_missing");
    if (/Agreed: \d+ paise/i.test(raw)) return t("payment over limit");
  }
  const err = error as { code?: string; constraint?: string };
  if (err?.code === "23505") {
    if (err.constraint?.includes("registration")) return t("duplicate_truck");
    return t("record_exists");
  }
  if (err?.code === "23503") return t("linked_record_missing");
  if (err?.code === "23514") return t("db_check_failed");
  if (err?.code === "42501") return t("role_change_denied");
  return t("generic_error");
}

export function str(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export function optionalStr(formData: FormData, name: string): string | undefined {
  const value = str(formData, name);
  return value === "" ? undefined : value;
}

export function numField(formData: FormData, name: string): number | undefined {
  const raw = str(formData, name);
  if (raw === "") return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/**
 * Converts an IST `<input type="datetime-local">` value (wall-clock time in
 * India) into the correct UTC instant. India has a fixed +05:30 offset.
 */
export function istDateTime(formData: FormData, name: string): Date | undefined {
  const raw = str(formData, name);
  if (!raw) return undefined;
  const date = new Date(`${raw.length === 16 ? `${raw}:00` : raw}+05:30`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export function formValues(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}

export function redirectWith(path: string, params: { ok?: string; error?: string }): string {
  const search = new URLSearchParams();
  if (params.ok) search.set("ok", params.ok);
  if (params.error) search.set("error", params.error);
  const query = search.toString();
  return query ? `${path}?${query}` : path;
}
