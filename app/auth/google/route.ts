import { NextResponse } from "next/server";
import { createSupabaseAuthClient, googleAuthEnabled } from "@/lib/auth/supabase-server";

export const dynamic = "force-dynamic";

/**
 * GET /auth/google — start Google sign-in through Supabase Auth.
 *
 * The Supabase project must have the Google provider enabled. See
 * docs/GOOGLE_AUTH.md for the dashboard steps.
 */
export async function GET(request: Request) {
  if (!googleAuthEnabled()) {
    return NextResponse.redirect(
      loginError(request, "Google sign-in needs Supabase Auth. Set AUTH_PROVIDER=supabase and the Supabase keys."),
    );
  }

  const origin = siteOrigin(request);
  const supabase = await createSupabaseAuthClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}/auth/callback`,
      skipBrowserRedirect: true,
      queryParams: { prompt: "select_account" },
    },
  });

  if (error || !data.url) {
    return NextResponse.redirect(
      loginError(request, error?.message ?? "Google sign-in could not be started."),
    );
  }

  return NextResponse.redirect(data.url);
}

function siteOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL;
  if (configured) return configured.replace(/\/+$/, "");
  return new URL(request.url).origin;
}

function loginError(request: Request, message: string): URL {
  return new URL(`/login?error=${encodeURIComponent(message)}`, siteOrigin(request));
}
