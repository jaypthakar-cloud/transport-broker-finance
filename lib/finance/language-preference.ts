/** Server-only language preference data access for a broker profile.
 *
 *  Every query runs through `withUserContext(userId, ...)`, so Postgres Row
 *  Level Security applies: the `brokers` update policy only allows a member of
 *  that organisation to write, and reads only return the user's own broker.
 *
 *  Never import this module from a Client Component. Client code must call the
 *  server actions in `app/finance/language-actions.ts` instead.
 */

import { withUserContext } from "@/lib/db/connection";
import type { Language } from "./translations";

export type { Language };

export function isValidLanguage(code: string): code is Language {
  return code === "en" || code === "hi" || code === "gu";
}

/** Read the user's broker language. Returns null when no broker row exists. */
export async function loadLanguageForUser(userId: string): Promise<Language | null> {
  return withUserContext(userId, async (sql) => {
    const result = await sql.query<{ preferred_language: string }>(
      `select preferred_language
       from brokers
       where id = (select org_id from organization_members where user_id = app.current_user_id())
       limit 1`,
    );
    const value = result.rows[0]?.preferred_language;
    return value && isValidLanguage(value) ? value : null;
  });
}

/** Save the user's broker language. RLS limits this to their own organisation. */
export async function saveLanguageForUser(
  userId: string,
  code: string,
): Promise<{ success: boolean; error?: string }> {
  if (!isValidLanguage(code)) {
    return { success: false, error: "Invalid language code" };
  }

  try {
    await withUserContext(userId, async (sql) => {
      const result = await sql.query<{ id: string }>(
        `update brokers set preferred_language = $1
         where id = (select org_id from organization_members where user_id = app.current_user_id())
         returning id`,
        [code],
      );
      if (result.rows.length === 0) {
        throw new Error("Broker profile not found");
      }
    });
    return { success: true };
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Unknown error" };
  }
}
