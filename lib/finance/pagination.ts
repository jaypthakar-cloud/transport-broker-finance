/** List pagination shared by services and route handlers. */

export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export interface PageParams {
  limit?: number;
  offset?: number;
}

export const PAGE_LIMITS = {
  contacts: { defaultLimit: 25, maxLimit: 100 },
  shipments: { defaultLimit: 25, maxLimit: 100 },
  payments: { defaultLimit: 50, maxLimit: 200 },
} as const;

export function clampPage(
  params: PageParams,
  limits: { defaultLimit: number; maxLimit: number },
): { limit: number; offset: number } {
  const rawLimit = Number.isFinite(params.limit) ? Math.trunc(params.limit as number) : limits.defaultLimit;
  const rawOffset = Number.isFinite(params.offset) ? Math.trunc(params.offset as number) : 0;
  return {
    limit: Math.min(Math.max(rawLimit, 1), limits.maxLimit),
    offset: Math.min(Math.max(rawOffset, 0), 1_000_000),
  };
}

export function pageOf<T>(items: T[], total: number, limit: number, offset: number): Page<T> {
  return { items, total, limit, offset, hasMore: offset + items.length < total };
}
