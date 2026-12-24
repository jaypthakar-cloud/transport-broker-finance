/** Drivers of the business. Read-only here: names, phones and their state. */

import { cache } from "react";
import { withUserContext } from "@/lib/db/connection";
import type { AppContext } from "@/lib/auth/context";

export interface DriverRow {
  id: string;
  name: string;
  phone: string;
  licenseNumber: string | null;
  status: string;
}

export const listDrivers = cache(async (ctx: AppContext): Promise<DriverRow[]> => {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `select id, name, contact_number, license_number, status
       from drivers
       where org_id = $1 and is_active
       order by name`,
      [ctx.orgId],
    );
    return result.rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      phone: String(row.contact_number ?? ""),
      licenseNumber: row.license_number ? String(row.license_number) : null,
      status: String(row.status),
    }));
  });
});
