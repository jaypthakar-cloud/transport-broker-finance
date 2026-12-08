/**
 * Environment access. Nothing here is exported to the browser: all values are
 * read on the server only, so API keys and connection strings never ship in the
 * client bundle.
 */

export function authSecret(): string {
  const secret = process.env.AUTH_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET must be set to a long random value in production.");
  }
  return "development-only-secret-do-not-use-in-production";
}

export function authProvider(): "local" | "supabase" {
  return process.env.AUTH_PROVIDER === "supabase" ? "supabase" : "local";
}

export function supabaseConfig(): { url: string; anonKey: string } | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  return { url, anonKey };
}

export function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}
