/** Organisation profile and team membership (Module A foundation). */

import { randomUUID } from "node:crypto";
import { withSystemTransaction, withUserContext } from "@/lib/db/connection";
import { iso } from "@/lib/db/map";
import type { AppContext, OrgRole } from "@/lib/auth/context";
import { NotFoundError, ForbiddenError, UserFacingError } from "./errors";
import { hashPassword } from "@/lib/auth/password";
import { authProvider } from "@/lib/env";
import { assertCanManageUsers } from "@/lib/finance/access";

export interface OrganizationProfile {
  id: string;
  name: string;
  legalName: string | null;
  gstin: string | null;
  city: string | null;
  state: string | null;
  contactPhone: string | null;
  createdAt: string | null;
}

export interface TeamMember {
  userId: string;
  fullName: string | null;
  email: string | null;
  role: OrgRole;
  joinedAt: string | null;
}

export async function getOrganization(ctx: AppContext): Promise<OrganizationProfile> {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `select id, name, legal_name, gstin, city, state, contact_phone, created_at
       from organizations where id = $1`,
      [ctx.orgId],
    );
    const row = result.rows[0];
    if (!row) throw new NotFoundError("Organisation");
    return {
      id: String(row.id),
      name: String(row.name),
      legalName: (row.legal_name as string | null) ?? null,
      gstin: (row.gstin as string | null) ?? null,
      city: (row.city as string | null) ?? null,
      state: (row.state as string | null) ?? null,
      contactPhone: (row.contact_phone as string | null) ?? null,
      createdAt: iso(row.created_at),
    };
  });
}

export async function updateOrganization(
  ctx: AppContext,
  input: {
    name: string;
    legalName?: string;
    gstin?: string;
    city?: string;
    state?: string;
    contactPhone?: string;
  },
): Promise<void> {
  if (ctx.role !== "owner") {
    throw new ForbiddenError("Only the organisation owner can change company details.");
  }
  await withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `update organizations set name = $2, legal_name = $3, gstin = $4, city = $5, state = $6, contact_phone = $7
       where id = $1 returning id`,
      [
        ctx.orgId,
        input.name,
        input.legalName ?? null,
        input.gstin ?? null,
        input.city ?? null,
        input.state ?? null,
        input.contactPhone ?? null,
      ],
    );
    if (result.rows.length === 0) throw new NotFoundError("Organisation");
    await sql.query(
      `insert into audit_logs (org_id, user_id, action, entity, entity_id) values ($1,$2,'organization.updated','organization',$1)`,
      [ctx.orgId, ctx.userId],
    );
  });
}

export async function addStaff(
  ctx: AppContext,
  input: { fullName: string; email: string; password: string },
): Promise<void> {
  assertCanManageUsers(ctx);
  if (authProvider() !== "local") {
    throw new UserFacingError("Staff accounts can only be added when local password sign-in is enabled.");
  }
  const fullName = input.fullName.trim();
  const email = input.email.trim().toLowerCase();
  const password = input.password;
  if (fullName.length < 2 || fullName.length > 160) {
    throw new UserFacingError("Enter a name between 2 and 160 characters.");
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new UserFacingError("Enter a valid email address.");
  }
  if (password.length < 8 || password.length > 200) {
    throw new UserFacingError("Choose a password between 8 and 200 characters.");
  }
  const passwordHash = await hashPassword(password);

  await withSystemTransaction(async (sql) => {
    const existing = await sql.query<{ id: string }>(
      `select id from auth.users where lower(email) = $1`,
      [email],
    );
    let userId = existing.rows[0]?.id;
    if (userId) {
      const memberships = await sql.query<{ org_id: string }>(
        `select org_id from organization_members where user_id = $1`,
        [userId],
      );
      if (memberships.rows.some((row) => row.org_id !== ctx.orgId)) {
        throw new UserFacingError("This account already belongs to another organisation.");
      }
      if (memberships.rows.some((row) => row.org_id === ctx.orgId)) {
        throw new UserFacingError("This person already has access to your organisation.");
      }
    } else {
      userId = randomUUID();
      await sql.query(`insert into auth.users (id, email) values ($1, $2)`, [userId, email]);
      await sql.query(
        `insert into auth.local_credentials (user_id, password_hash) values ($1, $2)`,
        [userId, passwordHash],
      );
      await sql.query(
        `insert into profiles (id, full_name, email) values ($1, $2, $3)`,
        [userId, fullName, email],
      );
    }
    await sql.query(
      `insert into organization_members (org_id, user_id, role) values ($1, $2, 'staff')`,
      [ctx.orgId, userId],
    );
  });
}

export async function removeStaff(ctx: AppContext, userId: string): Promise<void> {
  assertCanManageUsers(ctx);
  await withSystemTransaction(async (sql) => {
    const member = await sql.query(
      `select user_id from organization_members where org_id = $1 and user_id = $2 and role = 'staff' for update`,
      [ctx.orgId, userId],
    );
    if (member.rows.length === 0) throw new NotFoundError("Staff member");
    await sql.query(`delete from auth.sessions where user_id = $1`, [userId]);
    await sql.query(
      `delete from organization_members where org_id = $1 and user_id = $2 and role = 'staff'`,
      [ctx.orgId, userId],
    );
  });
}

export interface SignInAuditEntry {
  email: string;
  attemptedAt: string;
  success: boolean;
  result: "success" | "bad_password" | "locked";
}

export async function listSignInAttempts(ctx: AppContext): Promise<SignInAuditEntry[]> {
  if (ctx.role !== "owner") throw new ForbiddenError("Only the organisation owner can view sign-in records.");
  return withSystemTransaction(async (sql) => {
    const result = await sql.query(
      `select a.email, a.attempted_at, a.success, a.result
       from auth.sign_in_attempts a
       where a.user_id in (
         select m.user_id from organization_members m where m.org_id = $1
       )
       order by a.attempted_at desc
       limit 100`,
      [ctx.orgId],
    );
    return result.rows.map((row) => ({
      email: String(row.email),
      attemptedAt: iso(row.attempted_at) ?? new Date(0).toISOString(),
      success: row.success === true || row.success === "t",
      result: String(row.result) as SignInAuditEntry["result"],
    }));
  });
}

export async function listTeam(ctx: AppContext): Promise<TeamMember[]> {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `select m.user_id, m.role, m.created_at, p.full_name, p.email
       from organization_members m
       left join profiles p on p.id = m.user_id
       where m.org_id = $1
       order by m.created_at`,
      [ctx.orgId],
    );
    return result.rows.map((row) => ({
      userId: String(row.user_id),
      fullName: (row.full_name as string | null) ?? null,
      // Served from the profile mirror: the auth schema is not readable by the
      // application role. Members only ever see emails in their own organisation.
      email: (row.email as string | null) ?? null,
      role: row.role as OrgRole,
      joinedAt: iso(row.created_at),
    }));
  });
}

/** Owner-only access directory, queried with explicit organisation scoping. */
export async function listOrganizationAccess(ctx: AppContext): Promise<TeamMember[]> {
  assertCanManageUsers(ctx);
  return withSystemTransaction(async (sql) => {
    const result = await sql.query(
      `select m.user_id, m.role, m.created_at, p.full_name, p.email
       from organization_members m
       left join profiles p on p.id = m.user_id
       where m.org_id = $1
       order by case when m.role = 'owner' then 0 else 1 end, m.created_at`,
      [ctx.orgId],
    );
    return result.rows.map((row) => ({
      userId: String(row.user_id),
      fullName: (row.full_name as string | null) ?? null,
      email: (row.email as string | null) ?? null,
      role: row.role as OrgRole,
      joinedAt: iso(row.created_at),
    }));
  });
}
