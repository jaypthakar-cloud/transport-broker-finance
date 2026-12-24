/**
 * Authentication provider.
 *
 * Phase 1 ships a working local provider (email + password, scrypt hashes,
 * signed cookie). The Supabase Auth provider is implemented behind the same
 * interface and is selected with AUTH_PROVIDER=supabase once credentials exist.
 * Application code never knows which one is in use.
 */

import { randomUUID } from "node:crypto";
import { systemSql, withSystemTransaction, type SqlClient } from "@/lib/db/connection";
import { authProvider, supabaseConfig } from "@/lib/env";
import { hashPassword, verifyPassword } from "./password";
import {
  clearSessionCookie,
  readSessionCookie,
  writeSessionCookie,
  type Session,
} from "./session";
import { createSession, isSessionActive, revokeSession, SESSION_TTL_SECONDS } from "./sessions";
import { logFailedLogin } from "./login-attempts";

export interface SignUpInput {
  fullName: string;
  organizationName: string;
  email: string;
  password: string;
}

export interface SignInInput {
  email: string;
  password: string;
}

export class AuthError extends Error {}

const BAD_PASSWORD_MESSAGE = "Email or password is incorrect.";
const LOCKED_ACCOUNT_MESSAGE = "Too many wrong passwords. This account is locked for 15 minutes.";

interface SignInAccount {
  userId: string;
  email: string;
  passwordHash: string | null;
}

async function protectedSignIn(
  input: SignInInput,
  authenticate: (sql: SqlClient, account: SignInAccount | null) => Promise<Session | null>,
): Promise<Session> {
  const email = input.email.trim().toLowerCase();
  const sql = await systemSql();

  // One statement creates or locks the email counter and reads the account.
  const accountRows = await sql.query<{
    locked: boolean;
    user_id: string | null;
    email: string | null;
    password_hash: string | null;
  }>(
    `with c as (
       insert into auth.login_attempt_counters (email) values ($1)
       on conflict (email) do update set email = excluded.email
       returning coalesce(locked_until > now(), false) as locked
     )
     select c.locked, u.id as user_id, u.email, lc.password_hash
     from c
     left join auth.users u on lower(u.email) = $1
     left join auth.local_credentials lc on lc.user_id = u.id
     limit 1`,
    [email],
  );
  const found = accountRows.rows[0];
  const userId = found?.user_id ?? null;
  const account = userId
    ? { userId, email: found.email ?? email, passwordHash: found.password_hash ?? null }
    : null;

  if (found?.locked) {
    await sql.query(
      `insert into auth.sign_in_attempts (email, user_id, success, result)
       values ($1, $2, false, 'locked')`,
      [email, userId],
    );
    await logFailedLogin(sql, email, "locked");
    throw new AuthError(LOCKED_ACCOUNT_MESSAGE);
  }

  let session: Session | null = null;
  try {
    session = await authenticate(sql, account);
  } catch {
    // Treat provider rejection and invalid credentials alike at the UI.
  }

  if (!session) {
    const updated = await sql.query<{ failed_attempts: number }>(
      `with u as (
         update auth.login_attempt_counters
         set failed_attempts = case
               when locked_until is not null and locked_until <= now() then 1
               else failed_attempts + 1 end,
             locked_until = case
               when (case when locked_until is not null and locked_until <= now()
                          then 1 else failed_attempts + 1 end) >= 5
                 then now() + interval '15 minutes'
               else null end,
             updated_at = now()
         where email = $1
         returning failed_attempts
       ), a as (
         insert into auth.sign_in_attempts (email, user_id, success, result)
         select $1, $2, false,
                case when u.failed_attempts >= 5 then 'locked' else 'bad_password' end
         from u
       )
       select failed_attempts from u`,
      [email, userId],
    );
    const failures = Number(updated.rows[0]?.failed_attempts ?? 0);
    await logFailedLogin(
      sql,
      email,
      failures >= 5 ? "locked" : userId ? "wrong password" : "no account",
    );
    throw new AuthError(failures >= 5 ? LOCKED_ACCOUNT_MESSAGE : BAD_PASSWORD_MESSAGE);
  }

  // One statement records the session (local provider), clears the failure
  // counter and writes the sign-in log. If the account was locked between the
  // password check and here, no session row is written.
  const expiresAt = new Date(Date.now() + SESSION_TTL_SECONDS * 1000);
  const saved = await sql.query<{ ok: boolean }>(
    `with c as (
       select email from auth.login_attempt_counters
       where email = $4 and not (locked_until is not null and locked_until > now())
       for update
     ), s as (
       insert into auth.sessions (id, user_id, expires_at)
       select nullif($1, '')::uuid, $2::uuid, $3::timestamptz
       from c
       where nullif($1, '') is not null
       returning id
     ), r as (
       update auth.login_attempt_counters
       set failed_attempts = 0, locked_until = null, updated_at = now()
       where email = $4
         and exists (select 1 from c)
         and (nullif($1, '') is null or exists (select 1 from s))
     ), a as (
       insert into auth.sign_in_attempts (email, user_id, success, result)
       select $4, $2, true, 'success'
       where nullif($1, '') is null or exists (select 1 from s)
     )
     select (nullif($1, '') is null or exists (select 1 from s)) as ok`,
    [session.sessionId, session.userId, expiresAt, email],
  );
  if (!saved.rows[0]?.ok) throw new AuthError(LOCKED_ACCOUNT_MESSAGE);
  return session;
}

/** Write a successful external-provider sign-in to the same owner-visible audit log. */
export async function recordSuccessfulSignIn(email: string, userId: string): Promise<void> {
  await withSystemTransaction(async (sql) => {
    await sql.query(
      `insert into auth.sign_in_attempts (email, user_id, success, result)
       values ($1, $2, true, 'success')`,
      [email.trim().toLowerCase(), userId],
    );
  });
}

export async function recordFailedSignIn(email: string): Promise<void> {
  const normalizedEmail = email.trim().toLowerCase();
  await withSystemTransaction(async (sql) => {
    const user = await sql.query<{ id: string }>(
      `select id from auth.users where lower(email) = $1 limit 1`,
      [normalizedEmail],
    );
    await sql.query(
      `insert into auth.sign_in_attempts (email, user_id, success, result)
       values ($1, $2, false, 'bad_password')`,
      [normalizedEmail, user.rows[0]?.id ?? null],
    );
    await logFailedLogin(sql, normalizedEmail, "invalid email");
  });
}

export interface AuthProviderImpl {
  signUp(input: SignUpInput): Promise<Session>;
  signIn(input: SignInInput): Promise<Session>;
  signOut(): Promise<void>;
  getSession(): Promise<Session | null>;
}

/**
 * Creates profile, organisation and owner membership for a brand new user.
 * Returns early when the user is already a member of an organisation, so it is
 * safe to call after every sign-in (including Google OAuth).
 */
export async function bootstrapUser(
  sql: SqlClient,
  userId: string,
  email: string,
  fullName: string,
  organizationName: string,
): Promise<void> {
  await sql.query(
    `insert into profiles (id, full_name, email) values ($1, $2, $3)
     on conflict (id) do update set
       full_name = coalesce(profiles.full_name, excluded.full_name),
       email = coalesce(profiles.email, excluded.email)`,
    [userId, fullName, email],
  );
  const existing = await sql.query<{ n: number }>(
    `select count(*)::int as n from organization_members where user_id = $1`,
    [userId],
  );
  if (Number(existing.rows[0]?.n ?? 0) > 0) return;

  const orgId = randomUUID();
  await sql.query(
    `insert into organizations (id, name, created_by) values ($1, $2, $3)`,
    [orgId, organizationName, userId],
  );
  await sql.query(
    `insert into organization_members (org_id, user_id, role) values ($1, $2, 'owner')`,
    [orgId, userId],
  );
  await sql.query(
    `insert into audit_logs (org_id, user_id, action, entity, entity_id)
     values ($1, $2, 'organization.created', 'organization', $3)`,
    [orgId, userId, orgId],
  );
}

const localProvider: AuthProviderImpl = {
  async signUp(input) {
    const userId = randomUUID();
    const passwordHash = await hashPassword(input.password);

    await withSystemTransaction(async (sql) => {
      const existing = await sql.query<{ id: string }>(
        `select id from auth.users where lower(email) = lower($1)`,
        [input.email],
      );
      if (existing.rows.length > 0) {
        throw new AuthError("An account with this email already exists. Please sign in instead.");
      }
      await sql.query(`insert into auth.users (id, email) values ($1, $2)`, [userId, input.email]);
      await sql.query(
        `insert into auth.local_credentials (user_id, password_hash) values ($1, $2)`,
        [userId, passwordHash],
      );
      await bootstrapUser(sql, userId, input.email, input.fullName, input.organizationName);
    });

    const session = await createSession(userId);
    await writeSessionCookie({ userId, email: input.email, sessionId: session.id });
    return { userId, email: input.email, sessionId: session.id };
  },

  async signIn(input) {
    const session = await protectedSignIn(input, async (_sql, account) => {
      if (!account?.passwordHash) return null;
      if (!(await verifyPassword(input.password, account.passwordHash))) return null;
      return { userId: account.userId, email: account.email, sessionId: randomUUID() };
    });
    await writeSessionCookie(session);
    return session;
  },

  async signOut() {
    const session = await readSessionCookie();
    // Revoke on the server first, so a copied cookie is already dead even if
    // clearing the browser cookie fails.
    if (session) await revokeSession(session.sessionId);
    await clearSessionCookie();
  },

  async getSession() {
    const session = await readSessionCookie();
    if (!session) return null;
    // The signature is valid, but the session may have been revoked or expired.
    const active = await isSessionActive(session.sessionId, session.userId);
    return active ? session : null;
  },
};

async function supabaseProvider(): Promise<AuthProviderImpl> {
  const config = supabaseConfig();
  if (!config) {
    throw new Error(
      "AUTH_PROVIDER=supabase requires NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
    );
  }
  const { createServerClient } = await import("@supabase/ssr");
  const { cookies } = await import("next/headers");

  const client = async () => {
    const store = await cookies();
    return createServerClient(config.url, config.anonKey, {
      cookies: {
        getAll: () => store.getAll(),
        setAll: (
          list: Array<{
            name: string;
            value: string;
            options?: Parameters<typeof store.set>[2];
          }>,
        ) => {
          for (const { name, value, options } of list) {
            try {
              store.set(name, value, options);
            } catch {
              // Called from a Server Component render: middleware refreshes it.
            }
          }
        },
      },
    });
  };

  return {
    async signUp(input) {
      const supabase = await client();
      const { data, error } = await supabase.auth.signUp({
        email: input.email,
        password: input.password,
        options: { data: { full_name: input.fullName, organization_name: input.organizationName } },
      });
      if (error) throw new AuthError(error.message);
      if (!data.user) throw new AuthError("Sign-up failed. Please try again.");
      await withSystemTransaction((sql) =>
        bootstrapUser(sql, data.user!.id, input.email, input.fullName, input.organizationName),
      );
      return { userId: data.user.id, email: input.email, sessionId: "" };
    },

    async signIn(input) {
      return protectedSignIn(input, async () => {
        const supabase = await client();
        const { data, error } = await supabase.auth.signInWithPassword({
          email: input.email,
          password: input.password,
        });
        if (error || !data.user) return null;
        return { userId: data.user.id, email: data.user.email ?? input.email, sessionId: "" };
      });
    },

    async signOut() {
      const supabase = await client();
      await supabase.auth.signOut();
      await clearSessionCookie();
    },

    async getSession() {
      const supabase = await client();
      const { data } = await supabase.auth.getUser();
      if (!data.user) return null;
      // Supabase owns revocability of its own sessions; the local table is unused.
      return { userId: data.user.id, email: data.user.email ?? "", sessionId: "" };
    },
  };
}

export async function auth(): Promise<AuthProviderImpl> {
  return authProvider() === "supabase" ? supabaseProvider() : localProvider;
}
