/**
 * Explicit write check for the application layer.
 *
 * Row Level Security is still the guarantee: a viewer's INSERT/UPDATE returns
 * no rows or raises 42501. This check runs first so the user gets a clear 403
 * ("read-only role") instead of a misleading "not found" from a blocked UPDATE.
 */

import type { AppContext } from "@/lib/auth/context";
import { ForbiddenError } from "@/lib/services/errors";

export function assertCanWrite(ctx: AppContext): void {
  if (!ctx.canWrite) throw new ForbiddenError();
}

export function assertCanManageUsers(ctx: AppContext): void {
  if (ctx.role !== "owner") {
    throw new ForbiddenError("Only the organisation owner can manage staff.");
  }
}

export function assertCanManageCompany(ctx: AppContext): void {
  if (ctx.role !== "owner") {
    throw new ForbiddenError("Only the organisation owner can change company settings.");
  }
}
