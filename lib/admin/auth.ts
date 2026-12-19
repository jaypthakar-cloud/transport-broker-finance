/**
 * Owner console sign-in.
 *
 * This is deliberately separate from the broker login:
 *  - it uses its own cookie, `hisaab_admin`, signed with AUTH_SECRET;
 *  - the email must be on PLATFORM_ADMIN_EMAILS (default the owner's email);
 *  - the password hash lives in platform_admins, never in a broker table.
 *
 * A normal broker session (hisaab_session) never satisfies these checks.
 * Passwords and hashes are never logged or returned.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { authSecret } from "@/lib/env";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { systemSql, withSystemTransaction } from "@/lib/db/connection";

export const ADMIN_COOKIE = "hisaab_admin";
/** 30 days, as the console is for one person on their own devices. */
const ADMIN_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;
const DEFAULT_ADMIN_EMAIL = "jaypthakar@gmail.com";

interface AdminCookiePayload {
  email: string;
  exp: number;
}

function sign(value: string): string {
  return createHmac("sha256", authSecret()).update(value).digest("base64url");
}

/** True when the email is allowed to own the console. */
export function isPlatformAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (normalized === DEFAULT_ADMIN_EMAIL) return true;
  const configured = process.env.PLATFORM_ADMIN_EMAILS ?? "";
  return configured
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean)
    .includes(normalized);
}

function encodeAdminCookie(email: string): string {
  const payload: AdminCookiePayload = {
    email: email.trim().toLowerCase(),
    exp: Math.floor(Date.now() / 1000) + ADMIN_MAX_AGE_SECONDS,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

function decodeAdminCookie(token: string | undefined): { email: string } | null {
  if (!token) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;

  const expected = sign(body);
  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as AdminCookiePayload;
    if (typeof payload.email !== "string" || payload.email.length === 0) return null;
    if (!Number.isFinite(payload.exp) || payload.exp * 1000 < Date.now()) return null;
    if (!isPlatformAdminEmail(payload.email)) return null;
    return { email: payload.email };
  } catch {
    return null;
  }
}

export async function readAdminCookie(): Promise<{ email: string } | null> {
  const store = await cookies();
  return decodeAdminCookie(store.get(ADMIN_COOKIE)?.value);
}

export async function writeAdminCookie(email: string): Promise<void> {
  const store = await cookies();
  store.set(ADMIN_COOKIE, encodeAdminCookie(email), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ADMIN_MAX_AGE_SECONDS,
  });
}

export async function clearAdminCookie(): Promise<void> {
  const store = await cookies();
  store.delete(ADMIN_COOKIE);
}

/** Sends anyone without a valid owner cookie to the console login. */
export async function requireAdmin(): Promise<{ email: string }> {
  const admin = await readAdminCookie();
  if (!admin) redirect("/admin/login");
  return admin;
}

/** First run: no admin password exists yet. */
export async function adminPasswordExists(): Promise<boolean> {
  const sql = await systemSql();
  const result = await sql.query<{ n: number }>("select count(*)::int as n from platform_admins");
  return Number(result.rows[0]?.n ?? 0) > 0;
}

/** Stores the first admin password. Fails if a password already exists. */
export async function createAdminPassword(email: string, password: string): Promise<void> {
  const normalized = email.trim().toLowerCase();
  if (!isPlatformAdminEmail(normalized)) throw new Error("This email is not the owner email.");
  if (password.length < 10) throw new Error("Use at least 10 characters.");
  const passwordHash = await hashPassword(password);
  await withSystemTransaction(async (sql) => {
    const existing = await sql.query<{ n: number }>(
      "select count(*)::int as n from platform_admins",
    );
    if (Number(existing.rows[0]?.n ?? 0) > 0) {
      throw new Error("An admin password already exists. Sign in instead.");
    }
    await sql.query(
      "insert into platform_admins (email, password_hash) values ($1, $2)",
      [normalized, passwordHash],
    );
  });
}

/** True when the email and password match the stored admin row. */
/** Replaces the owner password after checking the old one. */
export async function changeAdminPassword(
  email: string,
  oldPassword: string,
  newPassword: string,
): Promise<void> {
  if (newPassword.length < 10) throw new Error("Use at least 10 characters for the new password.");
  if (!(await checkAdminPassword(email, oldPassword))) throw new Error("The old password is wrong.");

  const passwordHash = await hashPassword(newPassword);
  await withSystemTransaction(async (sql) => {
    const result = await sql.query<{ email: string }>(
      `update platform_admins set password_hash = $2
       where lower(email) = $1 returning email`,
      [email.trim().toLowerCase(), passwordHash],
    );
    if (result.rows.length === 0) throw new Error("No admin password was found.");
  });
}

export async function checkAdminPassword(email: string, password: string): Promise<boolean> {
  const normalized = email.trim().toLowerCase();
  if (!isPlatformAdminEmail(normalized)) return false;
  const sql = await systemSql();
  const result = await sql.query<{ password_hash: string }>(
    "select password_hash from platform_admins where lower(email) = $1 limit 1",
    [normalized],
  );
  const row = result.rows[0];
  if (!row) return false;
  return verifyPassword(password, row.password_hash);
}

/** Sign-in check with a brute-force lock keyed by email.
 *  Returns ok=true on success. On failure returns the message to show. */
export async function adminSignIn(
  email: string,
  password: string,
): Promise<{ ok: boolean; error: string | null }> {
  const normalized = email.trim().toLowerCase();
  if (!isPlatformAdminEmail(normalized)) {
    return { ok: false, error: "Wrong email or password" };
  }

  return withSystemTransaction(async (sql) => {
    await sql.query(
      `insert into auth.login_attempt_counters (email) values ($1) on conflict (email) do nothing`,
      [normalized],
    );
    const counter = await sql.query<{ locked_until: string | null }>(
      `select locked_until from auth.login_attempt_counters where email = $1 for update`,
      [normalized],
    );
    const lockedUntilRaw = counter.rows[0]?.locked_until ?? null;
    const lockedUntil = lockedUntilRaw ? new Date(lockedUntilRaw) : null;
    const now = Date.now();
    if (lockedUntil && lockedUntil.getTime() > now) {
      const minutes = Math.max(1, Math.ceil((lockedUntil.getTime() - now) / 60000));
      return { ok: false, error: `Too many wrong tries. Try again in ${minutes} minutes.` };
    }

    const result = await sql.query<{ password_hash: string }>(
      "select password_hash from platform_admins where lower(email) = $1 limit 1",
      [normalized],
    );
    const row = result.rows[0];
    const passwordOk = row ? await verifyPassword(password, row.password_hash) : false;

    if (!passwordOk) {
      const updated = await sql.query<{ failed_attempts: number; locked_until: string | null }>(
        `update auth.login_attempt_counters
         set failed_attempts = case
               when locked_until is not null and locked_until <= now() then 1
               else failed_attempts + 1 end,
             locked_until = case
               when (case when locked_until is not null and locked_until <= now()
                          then 1 else failed_attempts + 1 end) >= 5
                 then now() + interval '15 minutes'
               else null end,
             updated_at = now()
         where email = $1
         returning failed_attempts, locked_until`,
        [normalized],
      );
      const failures = Number(updated.rows[0]?.failed_attempts ?? 0);
      const newLockedUntilRaw = updated.rows[0]?.locked_until ?? null;
      if (failures >= 5 && newLockedUntilRaw) {
        const minutes = Math.max(
          1,
          Math.ceil((new Date(newLockedUntilRaw).getTime() - Date.now()) / 60000),
        );
        return { ok: false, error: `Too many wrong tries. Try again in ${minutes} minutes.` };
      }
      return { ok: false, error: "Wrong email or password" };
    }

    await sql.query(
      `update auth.login_attempt_counters
       set failed_attempts = 0, locked_until = null, updated_at = now()
       where email = $1`,
      [normalized],
    );
    return { ok: true, error: null };
  });
}
