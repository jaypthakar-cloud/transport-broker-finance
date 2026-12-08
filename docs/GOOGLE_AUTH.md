# Google Sign-In

**Status: implemented, not tested.** No Supabase project or Google OAuth
credentials were available. Do not call Google login "working" until a real
sign-in has completed end to end.

Google sign-in uses **Supabase Auth**, the same provider that already exists for
`AUTH_PROVIDER=supabase`. Email/password login is unchanged. No second
authentication system was added.

---

## 1. How it works

```
/login  →  "Continue with Google"
        →  GET /auth/google          builds the Supabase OAuth URL (PKCE)
        →  accounts.google.com       user picks an account
        →  Supabase /auth/v1/callback
        →  GET /auth/callback        exchanges the code, sets the session cookie
        →  /overview
```

Files:

| Path | What it does |
| --- | --- |
| `app/auth/google/route.ts` | starts the flow, redirects to Google through Supabase |
| `app/auth/callback/route.ts` | exchanges the one-time code, creates profile and organisation for a first-time user |
| `lib/auth/supabase-server.ts` | one shared Supabase server client and the "is Google enabled" check |
| `lib/auth/provider.ts` | `bootstrapUser` — profile, organisation, owner membership; returns early for an existing member |

The session is the Supabase session cookie read by the existing `supabase`
provider. `getAppContext()` then loads the membership from
`organization_members`. The broker is always taken from the session, never from
the request.

A returning user keeps the membership they already have, so Google sign-in can
never join another broker's workspace. A first-time user gets a new
organisation with an `owner` membership. The organisation name comes from the
Google profile name; the user can rename it later.

---

## 2. Environment variables

| Variable | Required | Value |
| --- | --- | --- |
| `AUTH_PROVIDER` | yes | `supabase` |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | `https://PROJECT.supabase.co` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | the project **anon** key (never the service-role key) |
| `NEXT_PUBLIC_SITE_URL` | production | public base URL, e.g. `https://app.example.com`. The OAuth redirect is `NEXT_PUBLIC_SITE_URL + /auth/callback`. Empty locally = request origin |

`DATABASE_URL` still points at the same Supabase project (or another Postgres).
RLS does not depend on the auth provider.

---

## 3. Supabase dashboard configuration

1. **Authentication → Providers → Google**: enable it.
2. Paste the Google **Client ID** and **Client Secret** (next section).
3. **Authentication → URL Configuration**:
   - Site URL: `https://app.example.com`
   - Redirect URLs: add `https://app.example.com/auth/callback`
     and `http://127.0.0.1:3000/auth/callback` for local work.
4. **Authentication → Providers → Email**: keep enabled. Email/password must
   keep working.

## 4. Google Cloud Console configuration

1. Create (or open) a project at <https://console.cloud.google.com>.
2. **APIs and Services → OAuth consent screen**: external, app name, support
   email. Add the `.../auth/userinfo.email` and `.../auth/userinfo.profile`
   scopes.
3. **Credentials → Create credentials → OAuth client ID → Web application**.
4. Authorised JavaScript origins: `https://app.example.com`,
   `http://127.0.0.1:3000`.
5. Authorised redirect URI: `https://PROJECT.supabase.co/auth/v1/callback`.
   This is the Supabase callback, not the app callback.
6. Copy the client ID and secret into Supabase.

---

## 5. Security properties

- PKCE. The verifier is stored in an HttpOnly cookie by the Supabase server
  client and consumed once in `/auth/callback`.
- The callback accepts only a `code`; a provider error is shown on `/login`.
- The session cookie is set by Supabase Auth (`HttpOnly`, `SameSite=Lax`,
  `Secure` in production).
- Membership is resolved by the authenticated user id. No user or broker id is
  accepted from the URL or the body.
- The finance API keeps its same-origin check, rate limits and RLS.
- Email/password sign-in, registration and logout are unchanged.

## 6. What remains

- Live end-to-end test with real Google and Supabase credentials.
- Email verification and account-recovery settings in Supabase.
- A "link Google to my existing account" flow. Today a Google sign-in with an
  email that already has a password account is a separate Supabase identity;
  Supabase's automatic identity linking must be enabled if that is wanted.
- No Supabase project has been created or changed by this work.
