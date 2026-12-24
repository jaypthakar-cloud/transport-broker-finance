-- =============================================================================
-- 0016_console_v2.sql — owner console v2
--
-- 1. organizations.plan and organizations.paid_until — manual bookkeeping only.
--    No payment, no card and no gate. Plan is one of Trial, Paid or Free.
-- 2. login_attempts — the last 100 failed broker sign-ins. The console keeps
--    the table small by deleting older rows after each insert.
-- 3. app_errors — short, cleaned error notes written by the app error
--    boundary. No personal data is stored.
--
-- All three are read only through the database owner connection. The
-- browser-facing `authenticated` role gets no grant and there is no policy,
-- so a broker can never read them.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Plan and paid-until on the company row
-- ---------------------------------------------------------------------------
alter table organizations add column if not exists plan text not null default 'Trial';
alter table organizations add column if not exists paid_until date;

alter table organizations drop constraint if exists organizations_plan_check;
alter table organizations add constraint organizations_plan_check
  check (plan in ('Trial', 'Paid', 'Free'));

-- ---------------------------------------------------------------------------
-- Failed broker sign-ins, owner console only
-- ---------------------------------------------------------------------------
create table if not exists login_attempts (
  id uuid primary key default gen_random_uuid(),
  attempted_at timestamptz not null default now(),
  email text not null,
  reason text not null check (
    reason in ('wrong password', 'no account', 'locked', 'invalid email')
  )
);

create index if not exists login_attempts_time_idx
  on login_attempts (attempted_at desc);

alter table login_attempts enable row level security;
revoke all on login_attempts from authenticated;

-- ---------------------------------------------------------------------------
-- App errors, owner console only
-- ---------------------------------------------------------------------------
create table if not exists app_errors (
  id uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  page text not null,
  message text not null
);

create index if not exists app_errors_time_idx
  on app_errors (occurred_at desc);

alter table app_errors enable row level security;
revoke all on app_errors from authenticated;
