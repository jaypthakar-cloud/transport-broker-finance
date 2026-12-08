/**
 * Helpers shared by the finance route handlers.
 *
 * Every route:
 *   1. requires a signed-in user (the broker comes from the session only);
 *   2. checks that a state-changing request is same-origin (CSRF defence);
 *   3. applies a small in-process rate limit to mutations;
 *   4. maps errors to one consistent JSON shape.
 */

import { getAppContext, type AppContext } from "@/lib/auth/context";
import { ForbiddenError, NotFoundError, UserFacingError } from "@/lib/services/errors";
import { ZodError, z } from "zod";
import {
  enforceRateLimit,
  RATE_LIMITS,
  RateLimitError,
  type RateLimitRule,
} from "./rate-limit";
import { clampPage, type PageParams } from "./pagination";

export class ApiError extends Error {
  readonly status: number;
  readonly headers?: Record<string, string>;
  constructor(status: number, message: string, headers?: Record<string, string>) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.headers = headers;
  }
}

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Block cross-site state changes.
 *
 * The session cookie is SameSite=Lax. As a second check, browsers that send
 * `Origin` or `Sec-Fetch-Site` must match this site. Requests with neither
 * header (curl, server-to-server) are allowed and still need the session
 * cookie; see docs/FINANCE.md for the limitation.
 */
export function assertSameOrigin(request: Request): void {
  if (SAFE_METHODS.has(request.method.toUpperCase())) return;

  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    throw new ApiError(403, "Cross-site request blocked.");
  }

  const origin = request.headers.get("origin");
  if (!origin) return;

  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new ApiError(403, "Cross-site request blocked.");
  }

  const requestHost = new URL(request.url).host;
  const forwardedHost = request.headers.get("x-forwarded-host");
  const allowed = new Set([requestHost, forwardedHost].filter((value): value is string => !!value));
  if (!allowed.has(originHost)) {
    throw new ApiError(403, "Cross-site request blocked.");
  }
}

function mutatingLimits(pathname: string): RateLimitRule[] {
  const rules: RateLimitRule[] = [];
  if (pathname.endsWith("/payments")) rules.push(RATE_LIMITS.payment);
  if (pathname.endsWith("/reverse")) rules.push(RATE_LIMITS.reversal);
  if (pathname.endsWith("/contacts/import")) rules.push(RATE_LIMITS.import);
  rules.push(RATE_LIMITS.financialWrite);
  return rules;
}

export async function handleFinanceRequest(
  request: Request,
  fn: (ctx: AppContext) => Promise<Response>,
): Promise<Response> {
  try {
    const ctx = await getAppContext();
    if (!ctx) {
      return Response.json({ error: "Sign in first." }, { status: 401 });
    }

    if (!SAFE_METHODS.has(request.method.toUpperCase())) {
      assertSameOrigin(request);

      const pathname = new URL(request.url).pathname;
      for (const rule of mutatingLimits(pathname)) {
        enforceRateLimit(`${ctx.userId}:${rule.limit}:${rule.windowMs}`, rule);
      }
    }

    return await fn(ctx);
  } catch (error) {
    return errorResponse(error);
  }
}

export function errorResponse(error: unknown): Response {
  if (error instanceof ApiError) {
    return Response.json({ error: error.message }, { status: error.status, headers: error.headers });
  }
  if (error instanceof RateLimitError) {
    return Response.json(
      { error: error.message, retryAfterSeconds: error.retryAfterSeconds },
      { status: 429, headers: { "Retry-After": String(error.retryAfterSeconds) } },
    );
  }
  if (error instanceof ZodError) {
    return Response.json(
      {
        error: "Some values are not valid.",
        details: error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      },
      { status: 400 },
    );
  }
  if (error instanceof ForbiddenError) {
    return Response.json({ error: error.message }, { status: 403 });
  }
  if (error instanceof NotFoundError) {
    return Response.json({ error: error.message }, { status: 404 });
  }
  if (error instanceof UserFacingError) {
    return Response.json({ error: error.message }, { status: 400 });
  }
  const err = error as { code?: string; message?: string };
  if (err?.code === "42501") {
    return Response.json({ error: "Your role does not allow this change." }, { status: 403 });
  }
  if (err?.code === "23505") {
    return Response.json({ error: "This record already exists." }, { status: 409 });
  }
  console.error("[finance api]", error);
  return Response.json({ error: "Something went wrong. The change was not saved." }, { status: 500 });
}

const MAX_JSON_BYTES = 2_000_000;

export async function readJson(request: Request): Promise<unknown> {
  const declaredLength = Number(request.headers.get("content-length") ?? 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_JSON_BYTES) {
    throw new ApiError(413, "The request body is too large.");
  }
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    throw new UserFacingError("Send the body as JSON (Content-Type: application/json).");
  }
  try {
    return await request.json();
  } catch {
    throw new UserFacingError("Send a valid JSON body.");
  }
}

export function query(request: Request, name: string): string | null {
  const value = new URL(request.url).searchParams.get(name);
  return value && value.length > 0 ? value : null;
}

export function queryInt(request: Request, name: string): number | undefined {
  const raw = query(request, name);
  if (raw === null) return undefined;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : undefined;
}

/** Validate an id from the URL so a bad value is 400, not a 500. */
export function pathId(value: string): string {
  const parsed = z.string().uuid().safeParse(value);
  if (!parsed.success) throw new ApiError(400, "That id is not valid.");
  return parsed.data;
}

/** Optional UUID filter from the query string. */
export function queryUuid(request: Request, name: string): string | undefined {
  const raw = query(request, name);
  if (raw === null) return undefined;
  return pathId(raw);
}

export const MAX_JSON_BODY_BYTES = MAX_JSON_BYTES;

export function pageParams(
  request: Request,
  limits: { defaultLimit: number; maxLimit: number },
): { limit: number; offset: number } {
  const params: PageParams = {
    limit: queryInt(request, "limit"),
    offset: queryInt(request, "offset"),
  };
  return clampPage(params, limits);
}

export function csvResponse(filename: string, csv: string): Response {
  return new Response(`\uFEFF${csv}`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${filename}"`,
      "cache-control": "no-store",
    },
  });
}
