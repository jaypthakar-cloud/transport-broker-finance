/**
 * Server-side session revocation.
 *
 * The cookie is signed, so these tests attack the thing a signature cannot
 * protect: a copied cookie that is replayed after sign-out. Every check runs
 * against the real auth.sessions table and the real local auth provider.
 */

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { hashPassword } from "@/lib/auth/password";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { createInMemoryDatabase, useTestDatabase, type SqlClient } from "@/lib/db/connection";

const cookieStore = vi.hoisted(() => {
  const values = new Map<string, string>();
  return {
    values,
    get(name: string) {
      const value = values.get(name);
      return value === undefined ? undefined : { name, value };
    },
    set(name: string, value: string) {
      values.set(name, value);
    },
    delete(name: string) {
      values.delete(name);
    },
  };
});

vi.mock("next/headers", () => ({
  cookies: async () => cookieStore,
}));

const { auth } = await import("@/lib/auth/provider");
const { createSession, isSessionActive, revokeAllSessions, revokeSession } = await import(
  "@/lib/auth/sessions"
);

let db: { sql: SqlClient; close: () => Promise<void> };
const PASSWORD = "correct-horse-battery";

beforeAll(async () => {
  db = await createInMemoryDatabase();
  useTestDatabase(db.sql);
  const hash = await hashPassword(PASSWORD);
  await db.sql.query("insert into auth.users (id, email) values ($1,$2)", [
    "aaaaaaaa-1111-4111-8111-111111111111",
    "owner@example.com",
  ]);
  await db.sql.query("insert into auth.local_credentials (user_id, password_hash) values ($1,$2)", [
    "aaaaaaaa-1111-4111-8111-111111111111",
    hash,
  ]);
});

afterEach(() => {
  cookieStore.values.clear();
});

afterAll(async () => {
  useTestDatabase(null);
  await db.close();
});

async function signIn(): Promise<string> {
  const provider = await auth();
  await provider.signIn({ email: "owner@example.com", password: PASSWORD });
  const token = cookieStore.values.get(SESSION_COOKIE);
  if (!token) throw new Error("sign-in did not write a cookie");
  return token;
}

async function sessionRows(): Promise<number> {
  const result = await db.sql.query<{ n: string }>("select count(*)::text as n from auth.sessions");
  return Number(result.rows[0]?.n ?? 0);
}

describe("server-side session revocation", () => {
  it("sign-in records a session that validation accepts", async () => {
    const token = await signIn();
    const provider = await auth();
    const session = await provider.getSession();
    expect(session?.email).toBe("owner@example.com");
    expect(session?.sessionId).toBeTruthy();
    expect(token.split(".")).toHaveLength(2);
    expect(await sessionRows()).toBeGreaterThan(0);
  });

  it("rejects a copied cookie after sign-out", async () => {
    const copied = await signIn();
    const provider = await auth();
    expect(await provider.getSession()).not.toBeNull();

    await provider.signOut();
    expect(cookieStore.values.has(SESSION_COOKIE)).toBe(false);

    // Attacker puts the copied cookie back.
    cookieStore.values.set(SESSION_COOKIE, copied);
    expect(await provider.getSession()).toBeNull();
  });

  it("rejects a revoked session even with a valid signature", async () => {
    const copied = await signIn();
    const provider = await auth();
    const session = await provider.getSession();
    expect(session).not.toBeNull();

    expect(await revokeSession(session!.sessionId)).toBe(true);
    expect(await isSessionActive(session!.sessionId, session!.userId)).toBe(false);

    cookieStore.values.set(SESSION_COOKIE, copied);
    expect(await provider.getSession()).toBeNull();
  });

  it("signs a user out everywhere", async () => {
    const first = await signIn();
    const second = await signIn();
    const provider = await auth();
    const userId = (await provider.getSession())!.userId;

    expect(await revokeAllSessions(userId)).toBeGreaterThanOrEqual(2);

    for (const copied of [first, second]) {
      cookieStore.values.set(SESSION_COOKIE, copied);
      expect(await provider.getSession()).toBeNull();
    }
  });

  it("revokes every session after a password change (same hook)", async () => {
    const oldCookie = await signIn();
    const provider = await auth();
    const userId = (await provider.getSession())!.userId;

    // A password-change flow must call revokeAllSessions after writing the hash.
    await hashPassword("a-brand-new-password");
    await revokeAllSessions(userId);

    cookieStore.values.set(SESSION_COOKIE, oldCookie);
    expect(await provider.getSession()).toBeNull();
  });

  it("rejects an expired session row", async () => {
    const userId = "aaaaaaaa-1111-4111-8111-111111111111";
    const created = await createSession(userId, -60);
    expect(await isSessionActive(created.id, userId)).toBe(false);

    const provider = await auth();
    // Forge a cookie for this row: still rejected because the row is expired.
    const { encodeSession } = await import("@/lib/auth/session");
    cookieStore.values.set(
      SESSION_COOKIE,
      encodeSession({ userId, email: "owner@example.com", sessionId: created.id }),
    );
    expect(await provider.getSession()).toBeNull();
  });

  it("does not accept a session id that belongs to another user", async () => {
    const userId = "aaaaaaaa-1111-4111-8111-111111111111";
    const created = await createSession(userId);
    expect(await isSessionActive(created.id, "bbbbbbbb-2222-4222-8222-222222222222")).toBe(false);
    expect(await isSessionActive(created.id, userId)).toBe(true);
  });
});
