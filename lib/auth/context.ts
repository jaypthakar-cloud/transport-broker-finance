/**
 * Per-request application context: who is signed in, and which organisation
 * they are acting for.
 */

import { redirect } from "next/navigation";
import { withUserContext } from "@/lib/db/connection";
import { auth } from "./provider";

export type OrgRole = "owner" | "manager" | "viewer";

export interface AppContext {
  userId: string;
  email: string;
  orgId: string;
  orgName: string;
  role: OrgRole;
  canWrite: boolean;
}

interface MembershipRow {
  org_id: string;
  org_name: string;
  role: OrgRole;
}

export async function getAppContext(): Promise<AppContext | null> {
  const provider = await auth();
  const session = await provider.getSession();
  if (!session) return null;

  const membership = await withUserContext(session.userId, async (sql) => {
    const result = await sql.query<MembershipRow>(
      `select o.id as org_id, o.name as org_name, m.role
       from organization_members m
       join organizations o on o.id = m.org_id
       where m.user_id = app.current_user_id()
       order by m.created_at
       limit 1`,
    );
    return result.rows[0];
  });

  if (!membership) return null;

  return {
    userId: session.userId,
    email: session.email,
    orgId: membership.org_id,
    orgName: membership.org_name,
    role: membership.role,
    canWrite: membership.role === "owner" || membership.role === "manager",
  };
}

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
