/** CSRF header checks, rate limiting and id validation, without a browser. */
import { describe, expect, it } from "vitest";
import { assertSameOrigin, ApiError, errorResponse, pathId, readJson, MAX_JSON_BODY_BYTES } from "../api";
import { enforceRateLimit, RateLimitError, resetRateLimits } from "../rate-limit";

function request(method: string, headers: Record<string, string> = {}): Request {
  return new Request("https://broker.example.com/api/finance/payments", { method, headers });
}

describe("same-origin (CSRF) check", () => {
  it("allows safe methods with any origin", () => {
    expect(() => assertSameOrigin(request("GET", { origin: "https://evil.example" }))).not.toThrow();
  });

  it("allows a same-origin browser request", () => {
    expect(() =>
      assertSameOrigin(request("POST", { origin: "https://broker.example.com", "sec-fetch-site": "same-origin" })),
    ).not.toThrow();
  });

  it("blocks a cross-site origin", () => {
    expect(() =>
      assertSameOrigin(request("POST", { origin: "https://evil.example", "sec-fetch-site": "cross-site" })),
    ).toThrow(/Cross-site request blocked/);
  });

  it("blocks a cross-site fetch even without an origin header", () => {
    expect(() => assertSameOrigin(request("POST", { "sec-fetch-site": "cross-site" }))).toThrow(
      /Cross-site request blocked/,
    );
  });

  it("allows a non-browser client that sends no origin headers", () => {
    expect(() => assertSameOrigin(request("POST"))).not.toThrow();
  });

  it("returns 403 JSON for the blocked case", () => {
    const response = errorResponse(new ApiError(403, "Cross-site request blocked."));
    expect(response.status).toBe(403);
  });
});

describe("rate limiting", () => {
  it("allows the limit and rejects the next attempt with a retry time", () => {
    resetRateLimits();
    const rule = { limit: 3, windowMs: 60_000 };
    const now = 1_000_000;
    enforceRateLimit("user:1", rule, now);
    enforceRateLimit("user:1", rule, now + 1_000);
    enforceRateLimit("user:1", rule, now + 2_000);

    let error: unknown;
    try {
      enforceRateLimit("user:1", rule, now + 3_000);
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(RateLimitError);
    expect((error as RateLimitError).retryAfterSeconds).toBeGreaterThan(0);

    const response = errorResponse(error);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).not.toBeNull();
  });

  it("forgets attempts after the window passes", () => {
    resetRateLimits();
    const rule = { limit: 1, windowMs: 1_000 };
    enforceRateLimit("user:2", rule, 5_000);
    expect(() => enforceRateLimit("user:2", rule, 6_001)).not.toThrow();
  });

  it("keeps separate buckets per user", () => {
    resetRateLimits();
    const rule = { limit: 1, windowMs: 60_000 };
    enforceRateLimit("user:a", rule, 10_000);
    expect(() => enforceRateLimit("user:b", rule, 10_000)).not.toThrow();
  });
});

describe("body checks", () => {
  it("rejects a JSON body that is too large", async () => {
    const request = new Request("https://broker.example.com/api/finance/contacts", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "content-length": String(MAX_JSON_BODY_BYTES + 1),
      },
      body: "{}",
    });
    await expect(readJson(request)).rejects.toThrow(/too large/i);
  });

  it("rejects a body that is not JSON", async () => {
    const request = new Request("https://broker.example.com/api/finance/contacts", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "hello",
    });
    await expect(readJson(request)).rejects.toThrow(/JSON/i);
  });
});

describe("id validation", () => {
  it("rejects a malformed id with 400 instead of a database error", () => {
    expect(() => pathId("not-a-uuid")).toThrow(/not valid/);
    expect(pathId("11111111-1111-4111-8111-111111111111")).toBe(
      "11111111-1111-4111-8111-111111111111",
    );
  });
});
