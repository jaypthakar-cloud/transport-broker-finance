/**
 * Signed session cookie.
 *
 * The cookie carries the user id, email and session id; it is signed with
 * AUTH_SECRET so it cannot be forged. The signature is not enough to sign in:
 * the session id must also exist in auth.sessions (see ./sessions.ts), which is
 * what makes sign-out and "sign out everywhere" work. Authorisation still
 * happens in Postgres (RLS), so a stolen cookie cannot read another
 * organisation's data.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { authSecret } from "@/lib/env";
import { SESSION_TTL_SECONDS } from "./sessions";

export const SESSION_COOKIE = "hisaab_session";
const MAX_AGE_SECONDS = SESSION_TTL_SECONDS;

export interface Session {
  userId: string;
  email: string;
  /** Row in auth.sessions. Missing means the cookie predates revocation. */
  sessionId: string;
}

interface CookiePayload extends Session {
  exp: number;
}

function sign(value: string): string {
  return createHmac("sha256", authSecret()).update(value).digest("base64url");
}

export function encodeSession(session: Session): string {
  const payload: CookiePayload = {
    ...session,
    exp: Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function decodeSession(token: string | undefined): Session | null {
  if (!token) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;

  const expected = sign(body);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as CookiePayload;
    if (!payload.userId || !payload.email) return null;
    // A cookie without a session id cannot be checked against auth.sessions.
    // Old cookies (before server-side revocation) are rejected, not trusted.
    if (typeof payload.sessionId !== "string" || payload.sessionId.length === 0) return null;
    if (payload.exp * 1000 < Date.now()) return null;
    return { userId: payload.userId, email: payload.email, sessionId: payload.sessionId };
  } catch {
    return null;
  }
}

export async function writeSessionCookie(session: Session): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE, encodeSession(session), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}

export async function readSessionCookie(): Promise<Session | null> {
  const store = await cookies();
  return decodeSession(store.get(SESSION_COOKIE)?.value);
}
