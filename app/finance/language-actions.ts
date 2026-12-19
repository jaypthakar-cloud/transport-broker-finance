"use server";

/** Server actions for the language selector.
 *  Client Components import these; the database code stays on the server.
 */

import { requireContext } from "@/lib/auth/context";
import { loadLanguageForUser, saveLanguageForUser, type Language } from "@/lib/finance/language-preference";

export async function getLanguagePreference(): Promise<Language | null> {
  const ctx = await requireContext();
  return loadLanguageForUser(ctx.userId);
}

export async function saveLanguagePreference(
  code: string,
): Promise<{ success: boolean; error?: string }> {
  const ctx = await requireContext();
  if (ctx.role !== "owner") {
    return { success: false, error: "Only the organisation owner can change company settings." };
  }
  return saveLanguageForUser(ctx.userId, code);
}
