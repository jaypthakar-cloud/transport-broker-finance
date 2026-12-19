"use server";

import { recordAppError } from "@/lib/admin/errors";

/**
 * Writes one short error note for the owner console. The message is cleaned
 * before it reaches the database, and the call never throws. The broker sees
 * only the normal error screen.
 */
export async function logAppError(page: string, message: string): Promise<void> {
  await recordAppError(page, message);
}
