/**
 * Usage tracking for owner/ops reporting.
 *
 * One cheap touch per authenticated request, no per-click logging, no page
 * names, no IP, no device details. Counts for activity come from existing
 * tables by `created_at`.
 */

import { systemSql, withSystemTransaction } from "@/lib/db/connection";
import type { AppContext } from "@/lib/auth/context";
import type { SqlClient } from "@/lib/db/connection";

/**
 * Touch today's usage row and the company last_seen_at, at most once per
 * request per company. Safe to call on every authenticated dashboard render.
 */
export async function touchTodayUsage(ctx: AppContext): Promise<void> {
  // The database function is security definer and scoped by company id, so a
  // single query is safe and avoids a transaction around every page view.
  const sql = await systemSql();
  await sql.query(`select app.touch_today_usage($1)`, [ctx.orgId]);
}

/**
 * Row shown on the admin usage page. Only counts and the account owner's own
 * contact details are included — no broker business content, no amounts, no
 * notes.
 */
export interface CompanyUsageRow {
  companyId: string;
  companyName: string;
  ownerName: string;
  ownerEmail: string | null;
  ownerPhone: string | null;
  signedUpAt: string | null;
  lastSeenAt: string | null;
  daysUsedLast7: number;
  daysUsedLast30: number;
  shipmentsThisMonth: number;
  paymentsAndReceiptsThisMonth: number;
  expensesThisMonth: number;
  peopleAndTrucksThisMonth: number;
  status: "Never used" | "Active" | "Going quiet" | "Dormant";
}

const SEVEN_DAYS_AGO = new Date(Date.now() - 7 * 86_400_000);
const THIRTY_DAYS_AGO = new Date(Date.now() - 30 * 86_400_000);
const START_OF_THIS_MONTH = new Date();
START_OF_THIS_MONTH.setDate(1);
START_OF_THIS_MONTH.setHours(0, 0, 0, 0);

export async function getCompanyUsageRows(): Promise<CompanyUsageRow[]> {
  const sql = await withSystemTransaction(async (sql: SqlClient) => {
    return sql;
  });

  const rowsResult = await sql.query<Record<string, unknown>>(
    `
with
  company AS (
    select
      o.id as company_id,
      o.name as company_name,
      coalesce(b.owner_name, p.full_name, o.name) as owner_name,
      coalesce(b.email, p.email) as owner_email,
      coalesce(b.phone, o.contact_phone) as owner_phone,
      o.created_at as signed_up_at,
      o.last_seen_at,
      case
        when o.last_seen_at is null then 'Never used'::text
        when o.last_seen_at >= $1 then 'Active'::text
        when o.last_seen_at >= $2 then 'Going quiet'::text
        else 'Dormant'::text
      end as status
    from organizations o
    left join brokers b on b.id = o.id
    left join profiles p on p.id = o.created_by
  ),
  days_used_7 as (
    select company_id, count(*)::int as n
    from usage_daily
    where day >= $1::date and day <= current_date
    group by company_id
  ),
  days_used_30 as (
    select company_id, count(*)::int as n
    from usage_daily
    where day >= $2::date and day <= current_date
    group by company_id
  ),
  this_month as (
    select
      company_id,
      (select count(*)::int from shipments s
        where s.broker_id = ud.company_id
          and s.created_at >= $3::timestamptz
          and s.created_at < $4::timestamptz) as shipments,
      (select count(*)::int from transactions t
        where t.broker_id = ud.company_id
          and t.created_at >= $3::timestamptz
          and t.created_at < $4::timestamptz
          and t.kind in ('payment', 'adjustment')
          and not exists (
            select 1 from transactions r where r.reverses_transaction_id = t.id
          )) as payments_and_receipts,
      (select count(*)::int from expenses e
        where e.broker_id = ud.company_id
          and e.created_at >= $3::timestamptz
          and e.created_at < $4::timestamptz) as expenses,
      (select count(*)::int from contacts c
        where c.broker_id = ud.company_id
          and c.created_at >= $3::timestamptz
          and c.created_at < $4::timestamptz) as people,
      (select count(*)::int from trucks tk
        where tk.broker_id = ud.company_id
          and tk.created_at >= $3::timestamptz
          and tk.created_at < $4::timestamptz) as trucks
    from usage_daily ud
    group by ud.company_id
  )
select
  c.company_id as company_id,
  c.company_name as company_name,
  c.owner_name as owner_name,
  c.owner_email as owner_email,
  c.owner_phone as owner_phone,
  c.signed_up_at,
  c.last_seen_at,
  coalesce(d7.n, 0) as days_used_last_7,
  coalesce(d30.n, 0) as days_used_last_30,
  coalesce(tm.shipments, 0) as shipments_this_month,
  coalesce(tm.payments_and_receipts, 0) as payments_and_receipts_this_month,
  coalesce(tm.expenses, 0) as expenses_this_month,
  coalesce(tm.people, 0) + coalesce(tm.trucks, 0) as people_and_trucks_this_month,
  c.status as status
from company c
left join days_used_7 d7 on d7.company_id = c.company_id
left join days_used_30 d30 on d30.company_id = c.company_id
left join this_month tm on tm.company_id = c.company_id
order by
  case c.status when 'Going quiet' then 0 when 'Dormant' then 1 when 'Never used' then 2 else 3 end,
  c.company_name
`,
    [
      SEVEN_DAYS_AGO.toISOString(),
      THIRTY_DAYS_AGO.toISOString(),
      START_OF_THIS_MONTH.toISOString(),
      new Date().toISOString(),
    ],
  );

  return rowsResult.rows.map((row) => ({
    companyId: String(row.company_id),
    companyName: String(row.company_name),
    ownerName: String(row.owner_name),
    ownerEmail: row.owner_email == null ? null : String(row.owner_email),
    ownerPhone: row.owner_phone == null ? null : String(row.owner_phone),
    signedUpAt: row.signed_up_at == null ? null : String(row.signed_up_at),
    lastSeenAt: row.last_seen_at == null ? null : String(row.last_seen_at),
    daysUsedLast7: Number(row.days_used_last_7),
    daysUsedLast30: Number(row.days_used_last_30),
    shipmentsThisMonth: Number(row.shipments_this_month),
    paymentsAndReceiptsThisMonth: Number(row.payments_and_receipts_this_month),
    expensesThisMonth: Number(row.expenses_this_month),
    peopleAndTrucksThisMonth: Number(row.people_and_trucks_this_month),
    status: (row.status as CompanyUsageRow["status"]) ?? "Never used",
  }));
}

/**
 * Allowed admin emails for the usage page. Always includes the seeded owner
 * email, and also the configured platform admin emails.
 */
export function isUsageAdmin(email: string | null): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  if (normalized === "demo@fleetfuel.local") return true;
  const configured = process.env.PLATFORM_ADMIN_EMAILS ?? "";
  if (!configured.trim()) return false;
  return configured
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .some((s) => s === normalized);
}
