/**
 * Data for the owner console.
 *
 * Only counts and the company's own contact details are selected. No customer
 * names, shipment numbers, amounts or broker business content is read here.
 * All queries run on the database owner connection and are scoped by company id.
 */

import { systemSql, withSystemTransaction } from "@/lib/db/connection";

export type CompanyStatus = "Never used" | "Active" | "Going quiet" | "Dormant";
export type PlanName = "Trial" | "Paid" | "Free";
export const PLAN_NAMES: PlanName[] = ["Trial", "Paid", "Free"];

export interface ConsoleCompany {
  companyId: string;
  companyName: string;
  ownerName: string;
  phone: string | null;
  email: string | null;
  signedUpAt: string;
  lastSeenAt: string | null;
  status: CompanyStatus;
  noteCount: number;
  plan: PlanName;
  paidUntil: string | null;
}

export interface ActivityCounts {
  today: number;
  last7: number;
  last30: number;
}

export interface CompanyDetail extends ConsoleCompany {
  daysUsedLast7: number;
  daysUsedLast30: number;
  shipments: number;
  payments: number;
  expenses: number;
  trucks: number;
  dealers: number;
}

export interface AdminNote {
  id: string;
  note: string;
  createdAt: string;
}

const STATUS_SQL = `
  case
    when o.last_seen_at is null then 'Never used'
    when o.last_seen_at >= now() - interval '7 days' then 'Active'
    when o.last_seen_at >= now() - interval '30 days' then 'Going quiet'
    else 'Dormant'
  end
`;

/** A date column may come back as a string or a Date, depending on driver. */
function isoDay(value: unknown): string | null {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

/** A time column may come back as a string or a Date, depending on driver. */
function isoTime(value: unknown): string {
  if (value == null) return "";
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function mapCompany(row: Record<string, unknown>): ConsoleCompany {
  return {
    companyId: String(row.company_id),
    companyName: String(row.company_name),
    ownerName: String(row.owner_name),
    phone: row.phone == null ? null : String(row.phone),
    email: row.email == null ? null : String(row.email),
    signedUpAt: isoTime(row.signed_up_at),
    lastSeenAt: row.last_seen_at == null ? null : isoTime(row.last_seen_at),
    status: (row.status as CompanyStatus) ?? "Never used",
    noteCount: Number(row.note_count ?? 0),
    plan: (row.plan as PlanName) ?? "Trial",
    paidUntil: isoDay(row.paid_until),
  };
}

const COMPANY_COLUMNS = `
  o.id as company_id,
  o.name as company_name,
  coalesce(b.owner_name, p.full_name, o.name) as owner_name,
  coalesce(b.phone, o.contact_phone) as phone,
  coalesce(b.email, p.email) as email,
  o.created_at as signed_up_at,
  o.last_seen_at,
  o.plan,
  o.paid_until,
  (select count(*)::int from admin_notes n where n.company_id = o.id) as note_count,
  ${STATUS_SQL} as status
`;

/** Brokers who opened the app today, in 7 days and in 30 days. */
export async function getActivityCounts(): Promise<ActivityCounts> {
  const sql = await systemSql();
  const result = await sql.query<{ today: number; last7: number; last30: number }>(`
    with opened as (
      select id as company_id, last_seen_at as seen_at
      from organizations
      where last_seen_at is not null
      union
      select company_id, day::timestamptz
      from usage_daily
    )
    select
      count(distinct company_id) filter (where seen_at >= current_date)::int as today,
      count(distinct company_id) filter (where seen_at >= current_date - 6)::int as last7,
      count(distinct company_id) filter (where seen_at >= current_date - 29)::int as last30
    from opened
  `);
  const row = result.rows[0];
  return {
    today: Number(row?.today ?? 0),
    last7: Number(row?.last7 ?? 0),
    last30: Number(row?.last30 ?? 0),
  };
}

/** One row per company, quietest last-seen first (never seen comes first). */
export async function listCompanies(): Promise<ConsoleCompany[]> {
  const sql = await systemSql();
  const result = await sql.query<Record<string, unknown>>(`
    select ${COMPANY_COLUMNS}
    from organizations o
    left join brokers b on b.id = o.id
    left join profiles p on p.id = o.created_by
    order by o.last_seen_at asc nulls first, lower(o.name)
  `);
  return result.rows.map(mapCompany);
}

/** Companies created in the last `days` days, newest first. */
export async function getSignupRows(days: number): Promise<ConsoleCompany[]> {
  const sql = await systemSql();
  const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
  const result = await sql.query<Record<string, unknown>>(
    `
    select ${COMPANY_COLUMNS}
    from organizations o
    left join brokers b on b.id = o.id
    left join profiles p on p.id = o.created_by
    where o.created_at >= $1
    order by o.created_at desc, lower(o.name)
    `,
    [cutoff],
  );
  return result.rows.map(mapCompany);
}

export interface UsageCalendarRow {
  companyId: string;
  companyName: string;
  opened: boolean[];
  openedCount: number;
}

export interface UsageCalendar {
  days: string[];
  rows: UsageCalendarRow[];
}

/** One column per day for the last `days` days, per company. */
export async function getUsageCalendar(days = 30): Promise<UsageCalendar> {
  const sql = await systemSql();
  const dayResult = await sql.query<{ day: string }>(
    `select to_char(d::date, 'YYYY-MM-DD') as day
     from generate_series(current_date - ($1::int - 1), current_date, interval '1 day') d
     order by d`,
    [days],
  );
  const dayList = dayResult.rows.map((row) => String(row.day));

  const used = await sql.query<{ company_id: string; day: string }>(
    `select u.company_id, to_char(u.day, 'YYYY-MM-DD') as day
     from usage_daily u
     where u.day >= current_date - ($1::int - 1)`,
    [days],
  );
  const byCompany = new Map<string, Set<string>>();
  for (const row of used.rows) {
    const id = String(row.company_id);
    const set = byCompany.get(id) ?? new Set<string>();
    set.add(String(row.day));
    byCompany.set(id, set);
  }

  const companies = await sql.query<{ company_id: string; company_name: string }>(
    `select id as company_id, name as company_name from organizations order by lower(name)`,
  );

  return {
    days: dayList,
    rows: companies.rows.map((row) => {
      const id = String(row.company_id);
      const set = byCompany.get(id) ?? new Set<string>();
      const opened = dayList.map((day) => set.has(day));
      return {
        companyId: id,
        companyName: String(row.company_name),
        opened,
        openedCount: opened.filter(Boolean).length,
      };
    }),
  };
}

export async function getCompanyDetail(companyId: string): Promise<CompanyDetail | null> {
  const sql = await systemSql();
  const result = await sql.query<Record<string, unknown>>(
    `
    select ${COMPANY_COLUMNS},
      (select count(*)::int from usage_daily u
        where u.company_id = o.id and u.day >= current_date - 6) as days_used_last_7,
      (select count(*)::int from usage_daily u
        where u.company_id = o.id and u.day >= current_date - 29) as days_used_last_30,
      (select count(*)::int from shipments s where s.broker_id = o.id) as shipments,
      (select count(*)::int from transactions t
        where t.broker_id = o.id
          and t.kind in ('payment', 'adjustment')
          and not exists (select 1 from transactions r where r.reverses_transaction_id = t.id)
      ) as payments,
      (select count(*)::int from expenses e where e.broker_id = o.id) as expenses,
      (select count(*)::int from trucks k where k.broker_id = o.id) as trucks,
      (select count(*)::int from contacts c
        where c.broker_id = o.id and 'dealer' = any(c.roles)) as dealers
    from organizations o
    left join brokers b on b.id = o.id
    left join profiles p on p.id = o.created_by
    where o.id = $1
    `,
    [companyId],
  );
  const row = result.rows[0];
  if (!row) return null;
  const base = mapCompany(row);
  return {
    ...base,
    daysUsedLast7: Number(row.days_used_last_7 ?? 0),
    daysUsedLast30: Number(row.days_used_last_30 ?? 0),
    shipments: Number(row.shipments ?? 0),
    payments: Number(row.payments ?? 0),
    expenses: Number(row.expenses ?? 0),
    trucks: Number(row.trucks ?? 0),
    dealers: Number(row.dealers ?? 0),
  };
}

/** The last `limit` failed broker sign-ins, newest first. */
export interface FailedSignIn {
  id: string;
  attemptedAt: string;
  email: string;
  reason: string;
}

export async function listFailedSignIns(limit = 20): Promise<FailedSignIn[]> {
  const sql = await systemSql();
  const result = await sql.query<{
    id: string;
    attempted_at: string;
    email: string;
    reason: string;
  }>(
    `select id, attempted_at, email, reason from login_attempts
     order by attempted_at desc, id desc limit $1`,
    [limit],
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    attemptedAt: isoTime(row.attempted_at),
    email: String(row.email),
    reason: String(row.reason),
  }));
}

/** The last `limit` app errors, newest first. */
export interface AppErrorRow {
  id: string;
  occurredAt: string;
  page: string;
  message: string;
}

export async function listAppErrors(limit = 20): Promise<AppErrorRow[]> {
  const sql = await systemSql();
  const result = await sql.query<{
    id: string;
    occurred_at: string;
    page: string;
    message: string;
  }>(
    `select id, occurred_at, page, message from app_errors
     order by occurred_at desc, id desc limit $1`,
    [limit],
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    occurredAt: isoTime(row.occurred_at),
    page: String(row.page),
    message: String(row.message),
  }));
}

/** Saves the manual plan word and the paid-until date for one company. */
export async function updateCompanyPlan(
  companyId: string,
  plan: PlanName,
  paidUntil: string | null,
): Promise<void> {
  if (!PLAN_NAMES.includes(plan)) throw new Error("Pick Trial, Paid or Free.");
  if (paidUntil !== null && !/^\d{4}-\d{2}-\d{2}$/.test(paidUntil)) {
    throw new Error("Type a valid date.");
  }
  await withSystemTransaction(async (sql) => {
    const result = await sql.query<{ id: string }>(
      `update organizations set plan = $2, paid_until = $3
       where id = $1 returning id`,
      [companyId, plan, paidUntil],
    );
    if (result.rows.length === 0) throw new Error("That company was not found.");
  });
}

export interface BrokerExportRow {
  companyName: string;
  ownerName: string;
  phone: string | null;
  email: string | null;
  signedUpAt: string;
  lastSeenAt: string | null;
  plan: PlanName;
  paidUntil: string | null;
  trips: number;
  payments: number;
}

/** One row per company for the CSV download. */
export async function getBrokerExportRows(): Promise<BrokerExportRow[]> {
  const sql = await systemSql();
  const result = await sql.query<Record<string, unknown>>(`
    select
      o.name as company_name,
      coalesce(b.owner_name, p.full_name, o.name) as owner_name,
      coalesce(b.phone, o.contact_phone) as phone,
      coalesce(b.email, p.email) as email,
      o.created_at as signed_up_at,
      o.last_seen_at,
      o.plan,
      o.paid_until,
      (select count(*)::int from shipments s where s.broker_id = o.id) as trips,
      (select count(*)::int from transactions t
        where t.broker_id = o.id
          and t.kind in ('payment', 'adjustment')
          and not exists (select 1 from transactions r where r.reverses_transaction_id = t.id)
      ) as payments
    from organizations o
    left join brokers b on b.id = o.id
    left join profiles p on p.id = o.created_by
    order by lower(o.name)
  `);
  return result.rows.map((row) => ({
    companyName: String(row.company_name),
    ownerName: String(row.owner_name),
    phone: row.phone == null ? null : String(row.phone),
    email: row.email == null ? null : String(row.email),
    signedUpAt: isoTime(row.signed_up_at),
    lastSeenAt: row.last_seen_at == null ? null : isoTime(row.last_seen_at),
    plan: (row.plan as PlanName) ?? "Trial",
    paidUntil: isoDay(row.paid_until),
    trips: Number(row.trips ?? 0),
    payments: Number(row.payments ?? 0),
  }));
}

export async function listNotes(companyId: string): Promise<AdminNote[]> {
  const sql = await systemSql();
  const result = await sql.query<{ id: string; note: string; created_at: string }>(
    `select id, note, created_at from admin_notes
     where company_id = $1
     order by created_at desc, id desc`,
    [companyId],
  );
  return result.rows.map((row) => ({
    id: String(row.id),
    note: String(row.note),
    createdAt: String(row.created_at),
  }));
}

export async function addNote(companyId: string, note: string): Promise<void> {
  const text = note.trim();
  if (text.length === 0) throw new Error("Type a note first.");
  if (text.length > 500) throw new Error("Keep the note under 500 characters.");
  await withSystemTransaction(async (sql) => {
    await sql.query(
      "insert into admin_notes (company_id, note) values ($1, $2)",
      [companyId, text],
    );
  });
}
