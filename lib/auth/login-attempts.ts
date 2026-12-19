/**
 * Failed broker sign-in records for the owner console.
 *
 * Only the email that was typed, the time and one short reason are stored.
 * The table is capped at 100 rows: each insert removes older rows. Logging
 * never blocks a sign-in, so any failure here is ignored.
 */

import type { SqlClient } from "@/lib/db/connection";

export type LoginFailReason = "wrong password" | "no account" | "locked" | "invalid email";

const KEEP_ROWS = 100;

export async function logFailedLogin(
  sql: SqlClient,
  email: string,
  reason: LoginFailReason,
): Promise<void> {
  try {
    const typed = email.trim().slice(0, 320) || "(blank)";
    await sql.query("insert into login_attempts (email, reason) values ($1, $2)", [
      typed,
      reason,
    ]);
    await sql.query(
      `delete from login_attempts
       where id in (
         select id from login_attempts
         order by attempted_at desc, id desc
         offset $1
       )`,
      [KEEP_ROWS],
    );
  } catch {
    // The sign-in path must not fail because the audit write failed.
  }
}
