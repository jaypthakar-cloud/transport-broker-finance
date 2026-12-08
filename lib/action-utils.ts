/** Helpers shared by server actions: form parsing, friendly error text. */

import { ZodError } from "zod";
import { PermissionError } from "@/lib/auth/context";
import { toUserMessage } from "@/lib/services/errors";

export function messageFor(error: unknown): string {
  if (error instanceof ZodError) {
    return error.issues[0]?.message ?? "Please check the values you entered.";
  }
  if (error instanceof PermissionError) return error.message;
  return toUserMessage(error);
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
