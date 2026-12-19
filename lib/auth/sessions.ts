/**
 * Server-side session records.
 *
 * A signed cookie proves it was issued by this server, but not that the session
 * is still allowed. Every cookie now carries a session id that must exist in
 * auth.sessions and must not be expired. Sign-out deletes the row, so a copied
 * cookie is rejected on its next use.
 *
 * All access goes through systemSql (the table owner); `authenticated` has no
 * grant and RLS has no policy, so the browser role cannot read session rows.
 */

import { randomUUID } from "node:crypto";
import { systemSql, withSystemTransaction } from "@/lib/db/connection";

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

export interface CreatedSession {
  id: string;
  expiresAt: Date;
}

export function sessionExpiry(ttlSeconds: number = SESSION_TTL_SECONDS, now: Date = new Date()): Date {
  return new Date(now.getTime() + ttlSeconds * 1000);
}

export async function createSession(
  userId: string,
  ttlSeconds: number = SESSION_TTL_SECONDS,
): Promise<CreatedSession> {
  const id = randomUUID();
  const expiresAt = sessionExpiry(ttlSeconds);
  await withSystemTransaction(async (sql) => {
    await sql.query("insert into auth.sessions (id, user_id, expires_at) values ($1, $2, $3)", [
      id,
      userId,
      expiresAt,
    ]);
  });
  return { id, expiresAt };
}

/** True only when the row exists, belongs to this user and has not expired. */
export async function isSessionActive(sessionId: string, userId: string): Promise<boolean> {
  if (!sessionId || !userId) return false;
  // One read needs no transaction: one round trip instead of three.
  const sql = await systemSql();
  const result = await sql.query<{ active: boolean }>(
    "select true as active from auth.sessions where id = $1 and user_id = $2 and expires_at > now()",
    [sessionId, userId],
  );
  return result.rows.length > 0;
}

/** Sign-out for one device. Returns true when a row was removed. */
export async function revokeSession(sessionId: string): Promise<boolean> {
  if (!sessionId) return false;
  return withSystemTransaction(async (sql) => {
    const result = await sql.query<{ id: string }>(
      "delete from auth.sessions where id = $1 returning id",
      [sessionId],
    );
    return result.rows.length > 0;
  });
}

/**
 * Sign-out everywhere. Use after a password change or when a device is lost.
 * Call this from every future password-change path.
 */
export async function revokeAllSessions(userId: string): Promise<number> {
  if (!userId) return 0;
  return withSystemTransaction(async (sql) => {
    const result = await sql.query<{ id: string }>(
      "delete from auth.sessions where user_id = $1 returning id",
      [userId],
    );
    return result.rows.length;
  });
}

/** Housekeeping: drop expired rows. Safe to call at any time. */
export async function deleteExpiredSessions(): Promise<number> {
  return withSystemTransaction(async (sql) => {
    const result = await sql.query<{ id: string }>(
      "delete from auth.sessions where expires_at <= now() returning id",
    );
    return result.rows.length;
  });
}
