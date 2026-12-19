/**
 * Per-request application context: who is signed in, and which organisation
 * they are acting for.
 */

import { cache } from "react";
import { redirect } from "next/navigation";
import { withUserContext, systemSql } from "@/lib/db/connection";
import { authProvider } from "@/lib/env";
import { auth } from "./provider";
import { readSessionCookie } from "./session";

export type OrgRole = "owner" | "staff" | "viewer";

export interface AppContext {
  userId: string;
  email: string;
  orgId: string;
  orgName: string;
  role: OrgRole;
  /** The signed-in person's name, for the account chip. */
  personName?: string;
  canWrite: boolean;
}

interface MembershipRow {
  full_name: string | null;
  org_id: string;
  org_name: string;
  role: OrgRole;
}

function toContext(session: { userId: string; email: string }, membership: MembershipRow): AppContext {
  return {
    userId: session.userId,
    email: session.email,
    orgId: membership.org_id,
    orgName: membership.org_name,
    role: membership.role,
    personName: (membership.full_name ?? "").trim() || session.email,
    canWrite: membership.role === "owner" || membership.role === "staff",
  };
}

/**
 * One lookup per request. The layout and the page both ask for the context, and
 * cache() makes the second ask free (no extra session or membership query).
 *
 * For the local provider the session check and membership lookup run as one
 * query, so the dashboard does not wait for two database round trips.
 */
export const getAppContext = cache(async (): Promise<AppContext | null> => {
  if (authProvider() === "local") {
    const session = await readSessionCookie();
    if (!session) return null;
    const sql = await systemSql();
    const result = await sql.query<MembershipRow>(
      `select o.id as org_id, o.name as org_name, m.role,
              (select p.full_name from profiles p where p.id = m.user_id) as full_name
       from auth.sessions s
       join organization_members m on m.user_id = s.user_id
       join organizations o on o.id = m.org_id
       where s.id = $1 and s.user_id = $2 and s.expires_at > now()
       order by m.created_at
       limit 1`,
      [session.sessionId, session.userId],
    );
    const membership = result.rows[0];
    if (!membership) return null;
    return toContext(session, membership);
  }

  const provider = await auth();
  const session = await provider.getSession();
  if (!session) return null;

  const membership = await withUserContext(session.userId, async (sql) => {
    const result = await sql.query<MembershipRow>(
      `select o.id as org_id, o.name as org_name, m.role,
              (select p.full_name from profiles p where p.id = m.user_id) as full_name
       from organization_members m
       join organizations o on o.id = m.org_id
       where m.user_id = app.current_user_id()
       order by m.created_at
       limit 1`,
    );
    return result.rows[0];
  });

  if (!membership) return null;
  return toContext(session, membership);
});

export async function requireContext(): Promise<AppContext> {
  const context = await getAppContext();
  if (!context) redirect("/login");
  return context;
}

export class PermissionError extends Error {}

export async function requireWritable(): Promise<AppContext> {
  const context = await requireContext();
  if (!context.canWrite) {
    throw new PermissionError("Your role is read-only. Ask the fleet owner for write access.");
  }
  return context;
}
