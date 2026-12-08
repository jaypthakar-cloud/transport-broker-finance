/**
 * In-memory sliding-window rate limiter for finance mutations.
 *
 * Scope: one Node process. A multi-instance deployment needs a shared store
 * (for example Redis or a database table); that is documented as a known
 * limitation. The limiter is a safety net against accidental double submits
 * and noisy clients, not a billing-grade quota.
 */

interface Window {
  hits: number[];
}

const windows = new Map<string, Window>();
const MAX_KEYS = 10_000;

export interface RateLimitRule {
  limit: number;
  windowMs: number;
}

export const RATE_LIMITS = {
  financialWrite: { limit: 60, windowMs: 60_000 },
  payment: { limit: 20, windowMs: 60_000 },
  reversal: { limit: 10, windowMs: 60_000 },
  import: { limit: 5, windowMs: 60_000 },
} as const satisfies Record<string, RateLimitRule>;

export class RateLimitError extends Error {
  readonly retryAfterSeconds: number;
  constructor(retryAfterSeconds: number) {
    super("Too many attempts. Wait a moment and try again.");
    this.name = "RateLimitError";
    this.retryAfterSeconds = Math.max(1, Math.ceil(retryAfterSeconds));
  }
}

/**
 * Record one attempt for `key` and throw when the limit is exceeded.
 * `now` is injectable so the behaviour can be tested without waiting.
 */
export function enforceRateLimit(key: string, rule: RateLimitRule, now = Date.now()): void {
  const cutoff = now - rule.windowMs;
  let window = windows.get(key);
  if (!window) {
    if (windows.size >= MAX_KEYS) {
      // Drop expired keys only; a bounded map prevents unbounded growth.
      for (const [existingKey, stored] of windows) {
        if (stored.hits.every((hit) => hit <= cutoff)) windows.delete(existingKey);
      }
      if (windows.size >= MAX_KEYS) windows.clear();
    }
    window = { hits: [] };
    windows.set(key, window);
  }

  window.hits = window.hits.filter((hit) => hit > cutoff);
  if (window.hits.length >= rule.limit) {
    const oldest = window.hits[0] ?? now;
    throw new RateLimitError((oldest + rule.windowMs - now) / 1000);
  }
  window.hits.push(now);
}

/** Test helper. Not used by the application. */
export function resetRateLimits(): void {
  windows.clear();
}
