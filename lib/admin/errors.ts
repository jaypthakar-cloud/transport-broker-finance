/**
 * Error notes for the owner console.
 *
 * The app error boundary sends a page path and a short message. Both are
 * cleaned here before they reach the table: e-mail addresses and long digit
 * runs are removed, control characters are dropped and the text is cut to a
 * short length. Nothing else about the request is stored.
 */

import { systemSql } from "@/lib/db/connection";

const KEEP_ROWS = 200;

/** Removes likely personal data and makes the text short and plain. */
export function cleanErrorMessage(raw: string): string {
  const text = String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, "[email]")
    .replace(/\b\d{6,}\b/g, "[number]")
    .replace(/\s+/g, " ")
    .trim();
  return text.slice(0, 200) || "Unknown error";
}

/** Keeps only a path: no query string, no host, no long input. */
export function cleanPage(raw: string): string {
  const path = String(raw ?? "").split("?")[0]?.split("#")[0] ?? "";
  const safe = path.startsWith("/") ? path : `/${path}`;
  return safe.slice(0, 120) || "/";
}

export async function recordAppError(pageRaw: string, messageRaw: string): Promise<void> {
  try {
    const sql = await systemSql();
    await sql.query("insert into app_errors (page, message) values ($1, $2)", [
      cleanPage(pageRaw),
      cleanErrorMessage(messageRaw),
    ]);
    await sql.query(
      `delete from app_errors
       where id in (
         select id from app_errors
         order by occurred_at desc, id desc
         offset $1
       )`,
      [KEEP_ROWS],
    );
  } catch {
    // Never throw from an error path: that would hide the first error.
  }
}
