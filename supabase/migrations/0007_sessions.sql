-- =============================================================================
-- 0007_sessions.sql — server-side session records
--
-- Before this table a signed cookie stayed valid until it expired, even after
-- sign-out: a copied cookie worked for up to seven days. Each cookie now names
-- a row in auth.sessions. Sign-out deletes the row, so the copied cookie stops
-- working on the next request. Deleting every row for a user signs that user
-- out everywhere (password change, lost device).
--
-- No business table, policy, grant or financial calculation changes.
-- Only the service role (the DATABASE_URL owner) touches this table: RLS is on,
-- there is no policy, and `authenticated` has no grant.
-- =============================================================================

create table if not exists auth.sessions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists sessions_user_idx on auth.sessions (user_id);
create index if not exists sessions_expiry_idx on auth.sessions (expires_at);

alter table auth.sessions enable row level security;

-- Explicit: the browser-facing role must never read or change session rows.
revoke all on auth.sessions from authenticated;
