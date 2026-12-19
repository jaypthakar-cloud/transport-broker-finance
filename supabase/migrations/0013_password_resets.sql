-- =============================================================================
-- 0013_password_resets.sql — forgot-password codes
--
-- One row per reset request. The six-digit code is never stored: only a keyed
-- hash of it. A code lives 15 minutes, works once, and dies after 5 wrong
-- tries (attempts). Rows are written and read only through the database owner
-- connection; the browser-facing `authenticated` role gets no grant and there
-- is no policy, so no broker can read another person's reset row.
-- =============================================================================

create table if not exists password_resets (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists password_resets_email_idx
  on password_resets (lower(email), created_at desc);

alter table password_resets enable row level security;
revoke all on password_resets from authenticated;

-- =============================================================================
-- Nothing on a data form is mandatory.
--
-- A truck owner, a dealer, a truck or an expense may be saved with every box
-- empty. A blank name becomes "No name" and a blank truck number becomes
-- "No number" in the app; these changes let the blank phone and the zero
-- amount reach the table, and keep "No number" trucks out of the unique rule
-- so a second blank truck can still be saved.
-- =============================================================================

alter table contacts drop constraint if exists contacts_phone_check;
alter table contacts alter column phone drop not null;

-- The old "diesel" category becomes the neutral "running cost" label. The
-- stored value is renamed too, so no fuel word stays in the product.
alter table expenses drop constraint if exists expenses_category_valid;
update expenses set category = 'running' where category = 'diesel';
alter table expenses add constraint expenses_category_valid check (
  category in ('running', 'driver', 'maintenance', 'toll', 'office', 'other')
);

alter table expenses drop constraint if exists expenses_amount_positive;
alter table expenses drop constraint if exists expenses_amount_not_negative;
alter table expenses add constraint expenses_amount_not_negative check (amount_paise >= 0);

drop index if exists trucks_registration_key;
create unique index if not exists trucks_registration_key
  on trucks (broker_id, registration_normalized)
  where registration_normalized is distinct from 'NONUMBER';
