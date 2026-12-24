/**
 * Session cookie security: a forged or expired cookie must never sign a user in.
 * The cookie is the only thing that identifies the user, so these checks are the
 * first line of the confidentiality guarantee. Server-side revocation is tested
 * separately in session-revocation.test.ts.
 */

import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decodeSession, encodeSession } from "@/lib/auth/session";
import { authSecret } from "@/lib/env";

const SID = "11111111-2222-4333-8444-555555555555";

function sign(body: string): string {
  return createHmac("sha256", authSecret()).update(body).digest("base64url");
}

function forge(payload: object, signature?: string): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${signature ?? sign(body)}`;
}

describe("session cookie", () => {
  it("round-trips a valid session", () => {
    const token = encodeSession({ userId: "user-1", email: "owner@example.com", sessionId: SID });
    expect(decodeSession(token)).toEqual({
      userId: "user-1",
      email: "owner@example.com",
      sessionId: SID,
    });
  });

  it("rejects a token whose payload was changed after signing", () => {
    const token = encodeSession({ userId: "user-1", email: "owner@example.com", sessionId: SID });
    const [, signature] = token.split(".");
    const changed = Buffer.from(
      JSON.stringify({
        userId: "user-2",
        email: "owner@example.com",
        sessionId: SID,
        exp: 9999999999,
      }),
    ).toString("base64url");
    expect(decodeSession(`${changed}.${signature}`)).toBeNull();
    expect(decodeSession(token)).not.toBeNull();
  });

  it("rejects a token signed with the wrong secret", () => {
    const token = forge(
      {
        userId: "user-1",
        email: "owner@example.com",
        sessionId: SID,
        exp: Math.floor(Date.now() / 1000) + 60,
      },
      "not-a-real-signature",
    );
    expect(decodeSession(token)).toBeNull();
  });

  it("rejects an expired token with a valid signature", () => {
    const expired = forge({
      userId: "user-1",
      email: "owner@example.com",
      sessionId: SID,
      exp: Math.floor(Date.now() / 1000) - 1,
    });
    expect(decodeSession(expired)).toBeNull();
  });

  it("rejects an old cookie that has no session id", () => {
    const legacy = forge({
      userId: "user-1",
      email: "owner@example.com",
      exp: Math.floor(Date.now() / 1000) + 60,
    });
    expect(decodeSession(legacy)).toBeNull();
  });

  it("rejects missing, malformed and unsigned values", () => {
    expect(decodeSession(undefined)).toBeNull();
    expect(decodeSession("")).toBeNull();
    expect(decodeSession("no-dot-here")).toBeNull();
    expect(decodeSession("body-only.")).toBeNull();
    expect(decodeSession(forge({ email: "owner@example.com" }))).toBeNull();
  });
});
