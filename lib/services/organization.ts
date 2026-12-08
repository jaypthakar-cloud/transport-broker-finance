/** Organisation profile and team membership (Module A foundation). */

import { withUserContext } from "@/lib/db/connection";
import { iso } from "@/lib/db/map";
import type { AppContext, OrgRole } from "@/lib/auth/context";
import { PermissionError } from "@/lib/auth/context";
import { NotFoundError } from "./errors";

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
    throw new PermissionError("Only the organisation owner can change company details.");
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
