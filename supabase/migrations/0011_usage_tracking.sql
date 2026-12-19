-- =============================================================================
-- 0011_usage_tracking.sql — cheap per-company activity tracking
--
-- Adds two things:
--   1. organizations.last_seen_at — when a logged-in member last opened any
--      page in the app. Updated at most once per request per company.
--   2. usage_daily — one row per (company, day) with a daily walk count.
--      Unique on (company_id, day). Counts are cheap: one upsert per request.
--
-- These tables are for owner-level usage reporting only. No broker business
-- content, no amounts, no notes, no IP, no device details is stored here.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Last-seen timestamp on the company row
-- ---------------------------------------------------------------------------

alter table organizations
  add column if not exists last_seen_at timestamptz;

create index if not exists organizations_last_seen_idx
  on organizations (last_seen_at desc);

-- ---------------------------------------------------------------------------
-- Daily usage rollup, one row per company per day
-- ---------------------------------------------------------------------------

create table if not exists usage_daily (
  company_id uuid not null,
  day date not null,
  walks integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint usage_daily_pkey primary key (company_id, day),
  constraint usage_daily_company_fk foreign key (company_id)
    references organizations(id) on delete cascade
);

create index if not exists usage_daily_day_idx on usage_daily (day);

drop trigger if exists set_updated_at on usage_daily;
create trigger set_updated_at before update on usage_daily
  for each row execute function app.set_updated_at();

alter table usage_daily enable row level security;

-- ---------------------------------------------------------------------------
-- Policies
-- ---------------------------------------------------------------------------
-- Owners of a company can read its own usage rows.
-- The admin usage page reads across all companies through the service role
-- (the migration runner / DATABASE_OWNER path), so `authenticated` needs no
-- cross-company grant here. This keeps the table scoped and small.

drop policy if exists usage_daily_select on usage_daily;
-- No cross-company grant to `authenticated`. The admin usage page reads this
-- table through the system role path (the owner of the connection), and access
-- is governed by the allow-list check in the app, not by RLS grants here.
create policy usage_daily_owner_select on usage_daily for select to authenticated
  using (
    exists (
      select 1 from organization_members m
      where m.org_id = company_id
        and m.user_id = app.current_user_id()
        and m.role = 'owner'
    )
  );

drop policy if exists usage_daily_insert on usage_daily;
create policy usage_daily_insert on usage_daily for insert to authenticated
  with check (
    exists (
      select 1 from organization_members m
      where m.org_id = company_id
        and m.user_id = app.current_user_id()
        and m.role = 'owner'
    )
  );

drop policy if exists usage_daily_update on usage_daily;
create policy usage_daily_update on usage_daily for update to authenticated
  using (
    exists (
      select 1 from organization_members m
      where m.org_id = company_id
        and m.user_id = app.current_user_id()
        and m.role = 'owner'
    )
  );

-- ---------------------------------------------------------------------------
-- Helpers used by the app for "touch today once per company"
-- ---------------------------------------------------------------------------

-- company_id here is the current user's organisation id.
-- The app sets app.user_id before calling this, so app.current_user_id() works.

create or replace function app.touch_today_usage(p_company_id uuid)
returns void
language plpgsql security definer set search_path = public, app as $$
declare
  v_now timestamptz := now();
  v_date date := current_date;
begin
  -- Update last seen on the company row (cheap, one row).
  update organizations
  set last_seen_at = v_now
  where id = p_company_id;

  -- Bump today's walk count, creating the row if needed.
  insert into usage_daily (company_id, day, walks, updated_at)
    values (p_company_id, v_date, 1, v_now)
    on conflict (company_id, day) do update
      set walks = usage_daily.walks + 1,
          updated_at = v_now
    where usage_daily.company_id = p_company_id;
end $$;

grant select, insert, update on usage_daily to authenticated;
