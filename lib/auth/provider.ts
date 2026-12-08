/**
 * Authentication provider.
 *
 * Phase 1 ships a working local provider (email + password, scrypt hashes,
 * signed cookie). The Supabase Auth provider is implemented behind the same
 * interface and is selected with AUTH_PROVIDER=supabase once credentials exist.
 * Application code never knows which one is in use.
 */

import { randomUUID } from "node:crypto";
import { withSystemTransaction, type SqlClient } from "@/lib/db/connection";
import { authProvider, supabaseConfig } from "@/lib/env";
import { hashPassword, verifyPassword } from "./password";
import {
  clearSessionCookie,
  readSessionCookie,
  writeSessionCookie,
  type Session,
} from "./session";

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

    await writeSessionCookie({ userId, email: input.email });
    return { userId, email: input.email };
  },

  async signIn(input) {
    const row = await withSystemTransaction(async (sql) => {
      const result = await sql.query<{ id: string; email: string; password_hash: string }>(
        `select u.id, u.email, c.password_hash
         from auth.users u
         join auth.local_credentials c on c.user_id = u.id
         where lower(u.email) = lower($1)`,
        [input.email],
      );
      return result.rows[0];
    });

    if (!row) throw new AuthError("Email or password is incorrect.");
    const ok = await verifyPassword(input.password, row.password_hash);
    if (!ok) throw new AuthError("Email or password is incorrect.");

    await writeSessionCookie({ userId: row.id, email: row.email });
    return { userId: row.id, email: row.email };
  },

  async signOut() {
    await clearSessionCookie();
  },

  async getSession() {
    return readSessionCookie();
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
      return { userId: data.user.id, email: input.email };
    },

    async signIn(input) {
      const supabase = await client();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: input.email,
        password: input.password,
      });
      if (error || !data.user) throw new AuthError("Email or password is incorrect.");
      return { userId: data.user.id, email: data.user.email ?? input.email };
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
      return { userId: data.user.id, email: data.user.email ?? "" };
    },
  };
}

export async function auth(): Promise<AuthProviderImpl> {
  return authProvider() === "supabase" ? supabaseProvider() : localProvider;
}
