/**
 * One Supabase Auth client for server routes.
 *
 * Used by the OAuth start and callback routes and nothing else. The existing
 * `supabase` auth provider in `provider.ts` builds the same client for
 * email/password; this module exists so the OAuth routes do not duplicate the
 * cookie plumbing. It is not a second authentication system: it is Supabase
 * Auth, the same one that already backs `AUTH_PROVIDER=supabase`.
 */

import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { authProvider, supabaseConfig } from "@/lib/env";

/** True only when Supabase Auth is selected and its public keys are set. */
export function googleAuthEnabled(): boolean {
  return authProvider() === "supabase" && supabaseConfig() !== null;
}

export async function createSupabaseAuthClient() {
  const config = supabaseConfig();
  if (!config) {
    throw new Error("Supabase Auth is not configured (NEXT_PUBLIC_SUPABASE_URL / _ANON_KEY).");
  }
  const store = await cookies();
  return createServerClient(config.url, config.anonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list: Array<{ name: string; value: string; options?: Parameters<typeof store.set>[2] }>) => {
        for (const { name, value, options } of list) {
          try {
            store.set(name, value, options);
          } catch {
            // Never throw from a cookie write during a server render.
          }
        }
      },
    },
  });
}
