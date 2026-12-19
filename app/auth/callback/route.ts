import { NextResponse } from "next/server";
import { createSupabaseAuthClient, googleAuthEnabled } from "@/lib/auth/supabase-server";
import { bootstrapUser, recordSuccessfulSignIn } from "@/lib/auth/provider";
import { withSystemTransaction } from "@/lib/db/connection";

export const dynamic = "force-dynamic";

/**
 * GET /auth/callback — finish Supabase Auth (Google) sign-in.
 *
 * 1. Exchanges the one-time code for a Supabase session (PKCE verifier is in
 *    the HttpOnly cookie set by /auth/google).
 * 2. Creates the profile and, for a first-time user, a new organisation with
 *    an `owner` membership. An existing member keeps the membership they
 *    already have, so this can never join another broker's workspace.
 * 3. Sends the user to the app.
 */
export async function GET(request: Request) {
  if (!googleAuthEnabled()) {
    return loginError(request, "Google sign-in is not enabled on this server.");
  }

  const url = new URL(request.url);
  const providerError = url.searchParams.get("error_description") ?? url.searchParams.get("error");
  if (providerError) return loginError(request, providerError);

  const code = url.searchParams.get("code");
  if (!code) return loginError(request, "Google sign-in was cancelled or returned no code.");

  const supabase = await createSupabaseAuthClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    return loginError(request, error?.message ?? "Google sign-in could not be completed.");
  }

  const user = data.user;
  const email = user.email ?? "";
  if (!email) return loginError(request, "The Google account has no email address.");

  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const fullName =
    firstText(metadata.full_name, metadata.name, user.email?.split("@")[0]) ?? "New user";
  const organizationName =
    firstText(metadata.organization_name) ?? `${fullName.split(" ")[0] ?? "My"} Transport`;

  try {
    // bootstrapUser returns early when the user already belongs to an
    // organisation, so a returning user is never moved or duplicated.
    await withSystemTransaction((sql) =>
      bootstrapUser(sql, user.id, email, fullName, organizationName),
    );
  } catch (failure) {
    console.error("[auth callback]", failure);
    return loginError(request, "Your account signed in, but the business profile could not be created.");
  }

  await recordSuccessfulSignIn(email, user.id);

  return NextResponse.redirect(new URL("/finance", siteOrigin(request)));
}

function firstText(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
  }
  return null;
}

function siteOrigin(request: Request): string {
  // Auth redirects must return to the host the user opened, even if an old
  // deployment URL remains in NEXT_PUBLIC_SITE_URL.
  return new URL(request.url).origin;
}

function loginError(request: Request, message: string): NextResponse {
  return NextResponse.redirect(
    new URL(`/login?error=${encodeURIComponent(message)}`, siteOrigin(request)),
  );
}
