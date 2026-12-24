-- =============================================================================
-- 0012_owner_console.sql — private owner console
--
-- Adds two tables that only the website owner uses:
--   1. platform_admins — one row with the owner's email and password hash.
--      The console login is separate from the broker login. The password is
--      hashed with the same scrypt helper the broker accounts use.
--   2. admin_notes — short private notes the owner writes about a company.
--
-- Both tables are read and written only through the database owner connection
-- (systemSql). The browser-facing `authenticated` role gets no grant and there
-- is no policy, so a signed-in broker can never read the notes or the hash.
-- =============================================================================

create table if not exists platform_admins (
  email text primary key,
  password_hash text not null,
  created_at timestamptz not null default now()
);

alter table platform_admins enable row level security;
revoke all on platform_admins from authenticated;

create table if not exists admin_notes (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references organizations(id) on delete cascade,
  note text not null check (length(btrim(note)) > 0),
  created_at timestamptz not null default now()
);

create index if not exists admin_notes_company_idx
  on admin_notes (company_id, created_at desc);

alter table admin_notes enable row level security;
revoke all on admin_notes from authenticated;
