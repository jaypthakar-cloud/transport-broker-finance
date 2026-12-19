/**
 * Forgot-password codes.
 *
 * A request writes one row: a keyed hash of a six-digit code, 15 minutes of
 * life, and an attempt counter. The code itself is never stored, never
 * returned to the browser and never logged. Five wrong tries kill the row.
 *
 * When SMTP settings are absent the code is not sent: the caller shows the
 * "call or WhatsApp" message instead, and the owner sets the password from
 * the owner console.
 */

import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { authSecret } from "@/lib/env";
import { systemSql, withSystemTransaction } from "@/lib/db/connection";
import { hashPassword } from "./password";
import { revokeAllSessions } from "./sessions";
import { smtpSettings, sendMail } from "@/lib/mail";

const CODE_TTL_MINUTES = 15;
const MAX_ATTEMPTS = 5;

function hashCode(email: string, code: string): string {
  return createHmac("sha256", authSecret())
    .update(`${email.trim().toLowerCase()}:${code}`)
    .digest("hex");
}

function sixDigits(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

export interface RequestResult {
  /** True when the code was handed to the mail server. */
  mailed: boolean;
}

/**
 * Creates a reset code for the email, when that email has an account.
 * The caller always shows the same first message, so the page never says
 * whether an email exists.
 */
export async function requestPasswordReset(emailRaw: string): Promise<RequestResult> {
  const email = emailRaw.trim().toLowerCase();
  const code = sixDigits();
  const codeHash = hashCode(email, code);

  const sql = await systemSql();
  const user = await sql.query<{ id: string }>(
    `select id from auth.users where lower(email) = $1 limit 1`,
    [email],
  );

  if (user.rows.length === 0) return { mailed: false };

  await withSystemTransaction(async (tx) => {
    // A new code replaces any earlier unused code for this email.
    await tx.query(`update password_resets set used_at = now() where lower(email) = $1 and used_at is null`, [
      email,
    ]);
    await tx.query(
      `insert into password_resets (email, code_hash, expires_at)
       values ($1, $2, now() + ($3 || ' minutes')::interval)`,
      [email, codeHash, String(CODE_TTL_MINUTES)],
    );
  });

  const settings = smtpSettings();
  if (!settings) return { mailed: false };

  await sendMail(
    settings,
    email,
    "Your HISAAB reset code",
    [
      "Your HISAAB password reset code is:",
      "",
      `    ${code}`,
      "",
      `The code works for ${CODE_TTL_MINUTES} minutes, one time only.`,
      "If you did not ask for a reset, ignore this message.",
      "",
      "HISAAB - Truck Broker Money",
    ].join("\n"),
  );
  return { mailed: true };
}

export type ResetOutcome = "ok" | "bad" | "expired" | "too-many";

/** Checks the code and replaces the password. The code works once. */
export async function resetPasswordWithCode(
  emailRaw: string,
  codeRaw: string,
  newPassword: string,
): Promise<ResetOutcome> {
  const email = emailRaw.trim().toLowerCase();
  const code = codeRaw.trim();
  if (!/^\d{6}$/.test(code)) return "bad";
  if (newPassword.length < 8) return "bad";

  const sql = await systemSql();
  const found = await sql.query<{
    id: string;
    code_hash: string;
    attempts: number;
    expired: boolean;
  }>(
    `select id, code_hash, attempts, (expires_at <= now()) as expired
     from password_resets
     where lower(email) = $1 and used_at is null
     order by created_at desc
     limit 1`,
    [email],
  );
  const row = found.rows[0];
  if (!row) return "expired";
  if (row.expired) return "expired";
  if (row.attempts >= MAX_ATTEMPTS) return "too-many";

  const expected = Buffer.from(row.code_hash, "utf8");
  const given = Buffer.from(hashCode(email, code), "utf8");
  const same = expected.length === given.length && timingSafeEqual(expected, given);

  if (!same) {
    const next = row.attempts + 1;
    await sql.query(
      `update password_resets
       set attempts = $2,
           used_at = case when $2 >= $3 then now() else used_at end
       where id = $1`,
      [row.id, next, MAX_ATTEMPTS],
    );
    return next >= MAX_ATTEMPTS ? "too-many" : "bad";
  }

  const user = await sql.query<{ id: string }>(
    `select id from auth.users where lower(email) = $1 limit 1`,
    [email],
  );
  const userId = user.rows[0]?.id;
  if (!userId) return "expired";

  const passwordHash = await hashPassword(newPassword);
  await withSystemTransaction(async (tx) => {
    await tx.query(
      `insert into auth.local_credentials (user_id, password_hash) values ($1, $2)
       on conflict (user_id) do update set password_hash = excluded.password_hash`,
      [userId, passwordHash],
    );
    await tx.query(`update password_resets set used_at = now() where id = $1`, [row.id]);
    await tx.query(
      `update auth.login_attempt_counters set failed_attempts = 0, locked_until = null where lower(email) = $1`,
      [email],
    );
  });

  // Every old session ends, so a leaked cookie cannot keep working.
  await revokeAllSessions(userId);
  return "ok";
}

/** Sets a broker's password from the owner console. Ends that broker's sessions. */
export async function setPasswordForCompany(companyId: string, newPassword: string): Promise<void> {
  if (newPassword.length < 8) throw new Error("Use at least 8 characters.");
  const sql = await systemSql();
  const user = await sql.query<{ user_id: string }>(
    `select m.user_id from organization_members m
     where m.org_id = $1 and m.role = 'owner'
     order by m.created_at limit 1`,
    [companyId],
  );
  const userId = user.rows[0]?.user_id;
  if (!userId) throw new Error("This company has no owner login.");

  const passwordHash = await hashPassword(newPassword);
  await withSystemTransaction(async (tx) => {
    await tx.query(
      `insert into auth.local_credentials (user_id, password_hash) values ($1, $2)
       on conflict (user_id) do update set password_hash = excluded.password_hash`,
      [userId, passwordHash],
    );
  });

  await revokeAllSessions(userId);
}
