/**
 * Row mapping helpers.
 *
 * Postgres drivers disagree about timestamp typing (Date vs string) and numeric
 * typing, so every value that leaves the database passes through here.
 */

export function iso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  const text = String(value);
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export function isoRequired(value: unknown): string {
  return iso(value) ?? new Date(0).toISOString();
}

/**
 * A date column as `YYYY-MM-DD`.
 *
 * Drivers disagree: some return `date` columns as a JS Date at local midnight,
 * others as text. String(Date) would give "Tue Dec 08", which is not a valid
 * API value, so Date values are formatted from their local parts (the parts
 * the driver parsed from the date-only value) and text is reduced to its date.
 */
export function dateOnly(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    const year = String(value.getFullYear()).padStart(4, "0");
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(String(value).trim());
  return match ? match[1] : null;
}

export function dateOnlyRequired(value: unknown): string {
  return dateOnly(value) ?? "1970-01-01";
}

export function num(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function numOr0(value: unknown): number {
  return num(value) ?? 0;
}

export function str<T extends string>(value: unknown, fallback: T): T {
  return typeof value === "string" && value.length > 0 ? (value as T) : fallback;
}
