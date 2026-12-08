-- =============================================================================
-- 0003_finance.sql — Transport broker financial ledger
--
-- Adds the money side of the product: brokers, contacts (dealers and truck
-- owners), trucks, shipments, configurable payment milestones, an append-only
-- transaction ledger, and the functions that calculate outstanding balances.
--
-- Rules that hold everywhere:
--   * Money is stored as integer paise (bigint). No floating point anywhere.
--   * A broker account is one organisation: brokers.id = organizations.id.
--     Every finance row carries broker_id and is protected by RLS.
--   * Agreed dealer freight and agreed truck-owner freight are separate
--     columns. Nothing assumes the two sides share a percentage.
--   * Transactions are append-only. Corrections are reversals plus a new
--     transaction; UPDATE and DELETE on the ledger raise an error.
--   * Valid money = kind 'payment' or 'adjustment' and not reversed.
--
-- Runs unchanged on Supabase Postgres and on the local embedded Postgres.
-- =============================================================================

create schema if not exists app;
set check_function_bodies = false;

-- ---------------------------------------------------------------------------
-- Enumerated domains
-- ---------------------------------------------------------------------------
do $$ begin
  create type contact_role as enum ('dealer', 'truck_owner');
exception when duplicate_object then null; end $$;

do $$ begin
  create type shipment_status as enum ('draft', 'in_transit', 'delivered', 'completed', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type milestone_side as enum ('dealer_receivable', 'truck_owner_payable');
exception when duplicate_object then null; end $$;

do $$ begin
  create type milestone_status as enum ('pending', 'due', 'completed', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type transaction_direction as enum ('money_in', 'money_out');
exception when duplicate_object then null; end $$;

do $$ begin
  create type transaction_kind as enum ('payment', 'adjustment', 'reversal');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Small normalisation helpers (also used by search)
-- ---------------------------------------------------------------------------
create or replace function app.normalize_phone(p_phone text) returns text
language sql immutable as $$
  select nullif(right(regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g'), 10), '')
$$;

create or replace function app.normalize_registration(p_registration text) returns text
language sql immutable as $$
  select nullif(upper(regexp_replace(coalesce(p_registration, ''), '[^A-Za-z0-9]', '', 'g')), '')
$$;

-- ---------------------------------------------------------------------------
-- Broker / business account
--
-- Business name, city and phone of the business itself stay on
-- `organizations` (one source of truth). This row adds the fields the finance
-- product needs and is the parent of every finance record.
-- ---------------------------------------------------------------------------
create table if not exists brokers (
  id uuid primary key references organizations(id) on delete cascade,
  owner_name text not null check (length(btrim(owner_name)) > 0),
  phone text not null check (length(btrim(phone)) > 0),
  email text,
  preferred_language text not null default 'en' check (preferred_language in ('en', 'hi', 'gu')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_updated_at on brokers;
create trigger set_updated_at before update on brokers
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Contacts: dealers, truck owners, or both.
-- One row per real person/business. `roles` is an array so a contact never has
-- to be duplicated to act on both sides of a shipment.
-- ---------------------------------------------------------------------------
create table if not exists contacts (
  id uuid primary key default gen_random_uuid(),
  broker_id uuid not null references brokers(id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  phone text not null check (length(btrim(phone)) > 0),
  phone_normalized text,
  company_name text,
  address text,
  roles contact_role[] not null default array['dealer']::contact_role[]
    check (array_length(roles, 1) >= 1),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint contacts_id_broker_key unique (id, broker_id)
);

create index if not exists contacts_broker_idx on contacts (broker_id);
create index if not exists contacts_name_idx on contacts (broker_id, lower(name));
create index if not exists contacts_company_idx on contacts (broker_id, lower(company_name));
create index if not exists contacts_phone_idx on contacts (broker_id, phone_normalized);
create index if not exists contacts_roles_idx on contacts using gin (roles);

create or replace function app.finance_contact_normalize() returns trigger
language plpgsql as $$
begin
  new.phone_normalized := app.normalize_phone(new.phone);
  if new.phone_normalized is null or length(new.phone_normalized) < 6 then
    raise exception 'Enter a valid phone number (at least 6 digits).' using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists finance_contact_normalize on contacts;
create trigger finance_contact_normalize before insert or update on contacts
  for each row execute function app.finance_contact_normalize();

drop trigger if exists set_updated_at on contacts;
create trigger set_updated_at before update on contacts
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Trucks. Registration numbers are normalised so "GJ 01 AB 1234" and
-- "gj-01-ab-1234" cannot become two trucks.
-- ---------------------------------------------------------------------------
create table if not exists trucks (
  id uuid primary key default gen_random_uuid(),
  broker_id uuid not null references brokers(id) on delete cascade,
  owner_contact_id uuid not null,
  registration_number text not null,
  registration_normalized text,
  vehicle_type text,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint trucks_id_broker_key unique (id, broker_id),
  constraint trucks_owner_fk foreign key (owner_contact_id, broker_id)
    references contacts (id, broker_id) on delete restrict
);

create unique index if not exists trucks_registration_key
  on trucks (broker_id, registration_normalized);
create index if not exists trucks_owner_idx on trucks (broker_id, owner_contact_id);

create or replace function app.finance_truck_normalize() returns trigger
language plpgsql as $$
begin
  new.registration_normalized := app.normalize_registration(new.registration_number);
  if new.registration_normalized is null or length(new.registration_normalized) < 4 then
    raise exception 'Enter a valid truck registration number.' using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists finance_truck_normalize on trucks;
create trigger finance_truck_normalize before insert or update on trucks
  for each row execute function app.finance_truck_normalize();

drop trigger if exists set_updated_at on trucks;
create trigger set_updated_at before update on trucks
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Shipments. Both sides have their own freight amount and their own pair of
-- percentages. Percentages are "initial" and "remaining" and must add to 100.
-- ---------------------------------------------------------------------------
create table if not exists shipments (
  id uuid primary key default gen_random_uuid(),
  broker_id uuid not null references brokers(id) on delete cascade,
  reference_number text not null,
  dealer_contact_id uuid not null,
  truck_owner_contact_id uuid not null,
  truck_id uuid not null,
  goods_description text,
  loading_location text,
  delivery_location text,
  dealer_freight_paise bigint not null check (dealer_freight_paise >= 0),
  truck_owner_freight_paise bigint not null check (truck_owner_freight_paise >= 0),
  dealer_initial_percent numeric(5, 2) not null default 90
    check (dealer_initial_percent between 0 and 100),
  dealer_remaining_percent numeric(5, 2) not null default 10
    check (dealer_remaining_percent between 0 and 100),
  truck_owner_initial_percent numeric(5, 2) not null default 90
    check (truck_owner_initial_percent between 0 and 100),
  truck_owner_remaining_percent numeric(5, 2) not null default 10
    check (truck_owner_remaining_percent between 0 and 100),
  status shipment_status not null default 'in_transit',
  shipment_date date not null default current_date,
  delivery_date date,
  notes text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shipments_id_broker_key unique (id, broker_id),
  constraint shipments_reference_key unique (broker_id, reference_number),
  constraint shipments_dealer_fk foreign key (dealer_contact_id, broker_id)
    references contacts (id, broker_id) on delete restrict,
  constraint shipments_owner_fk foreign key (truck_owner_contact_id, broker_id)
    references contacts (id, broker_id) on delete restrict,
  constraint shipments_truck_fk foreign key (truck_id, broker_id)
    references trucks (id, broker_id) on delete restrict,
  constraint shipments_dealer_percent_total
    check (dealer_initial_percent + dealer_remaining_percent = 100),
  constraint shipments_owner_percent_total
    check (truck_owner_initial_percent + truck_owner_remaining_percent = 100),
  constraint shipments_dates check (delivery_date is null or delivery_date >= shipment_date)
);

create index if not exists shipments_broker_date_idx on shipments (broker_id, shipment_date desc);
create index if not exists shipments_dealer_idx on shipments (broker_id, dealer_contact_id);
create index if not exists shipments_owner_idx on shipments (broker_id, truck_owner_contact_id);
create index if not exists shipments_truck_idx on shipments (broker_id, truck_id);
create index if not exists shipments_status_idx on shipments (broker_id, status);

create or replace function app.finance_validate_shipment() returns trigger
language plpgsql as $$
declare
  v_owner uuid;
begin
  select t.owner_contact_id into v_owner
  from trucks t
  where t.id = new.truck_id and t.broker_id = new.broker_id;

  if v_owner is null then
    raise exception 'The selected truck does not exist for this business.' using errcode = '23503';
  end if;

  if v_owner <> new.truck_owner_contact_id then
    raise exception 'The selected truck belongs to a different truck owner.' using errcode = '23514';
  end if;

  if new.reference_number is null or length(btrim(new.reference_number)) = 0 then
    new.reference_number := 'SHP-' || to_char(coalesce(new.shipment_date, current_date), 'YYMMDD')
      || '-' || upper(substr(replace(new.id::text, '-', ''), 1, 6));
  end if;

  new.created_by := coalesce(new.created_by, app.current_user_id());
  return new;
end $$;

drop trigger if exists finance_validate_shipment on shipments;
create trigger finance_validate_shipment before insert or update on shipments
  for each row execute function app.finance_validate_shipment();

drop trigger if exists set_updated_at on shipments;
create trigger set_updated_at before update on shipments
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Payment milestones: configurable names and statuses.
-- The business trigger for the final payment is NOT hardcoded. The default
-- schedule is created here, and the service layer can rename or re-date any
-- milestone later.
-- ---------------------------------------------------------------------------
create table if not exists payment_milestones (
  id uuid primary key default gen_random_uuid(),
  broker_id uuid not null references brokers(id) on delete cascade,
  shipment_id uuid not null,
  side milestone_side not null,
  sequence integer not null check (sequence > 0),
  name text not null check (length(btrim(name)) > 0),
  amount_paise bigint not null check (amount_paise >= 0),
  percentage numeric(5, 2) check (percentage is null or percentage between 0 and 100),
  status milestone_status not null default 'pending',
  due_date date,
  completed_at timestamptz,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint payment_milestones_shipment_fk foreign key (shipment_id, broker_id)
    references shipments (id, broker_id) on delete cascade,
  constraint payment_milestones_sequence_key unique (shipment_id, side, sequence)
);

create index if not exists payment_milestones_broker_idx
  on payment_milestones (broker_id, status, due_date);
create index if not exists payment_milestones_shipment_idx on payment_milestones (shipment_id);

create or replace function app.finance_seed_milestones() returns trigger
language plpgsql as $$
declare
  v_dealer_initial bigint;
  v_owner_initial bigint;
begin
  v_dealer_initial := round(new.dealer_freight_paise::numeric * new.dealer_initial_percent / 100)::bigint;
  v_owner_initial := round(new.truck_owner_freight_paise::numeric * new.truck_owner_initial_percent / 100)::bigint;

  insert into payment_milestones
    (broker_id, shipment_id, side, sequence, name, amount_paise, percentage, status)
  values
    (new.broker_id, new.id, 'dealer_receivable', 1, 'Initial payment from dealer',
      v_dealer_initial, new.dealer_initial_percent, 'pending'),
    (new.broker_id, new.id, 'dealer_receivable', 2, 'Remaining payment from dealer',
      new.dealer_freight_paise - v_dealer_initial, new.dealer_remaining_percent, 'pending'),
    (new.broker_id, new.id, 'truck_owner_payable', 1, 'Initial payment to truck owner',
      v_owner_initial, new.truck_owner_initial_percent, 'pending'),
    (new.broker_id, new.id, 'truck_owner_payable', 2, 'Remaining payment to truck owner',
      new.truck_owner_freight_paise - v_owner_initial, new.truck_owner_remaining_percent, 'pending');
  return new;
end $$;

drop trigger if exists finance_seed_milestones on shipments;
create trigger finance_seed_milestones after insert on shipments
  for each row execute function app.finance_seed_milestones();

drop trigger if exists set_updated_at on payment_milestones;
create trigger set_updated_at before update on payment_milestones
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------
-- Transactions: the append-only money ledger.
--
-- direction money_in  = money received from the dealer (dealer_contact_id)
-- direction money_out = money paid to the truck owner (truck_owner contact)
--
-- idempotency_key is unique per broker: a double-tapped "Save" cannot create
-- two payments. A correction is a `reversal` row pointing at the original;
-- the original stays in the database for ever and stops counting as valid.
-- ---------------------------------------------------------------------------
create table if not exists transactions (
  id uuid primary key default gen_random_uuid(),
  broker_id uuid not null references brokers(id) on delete cascade,
  shipment_id uuid not null,
  contact_id uuid not null,
  direction transaction_direction not null,
  kind transaction_kind not null default 'payment',
  amount_paise bigint not null check (amount_paise > 0),
  payment_date date not null default current_date,
  payment_method text,
  reference_number text,
  notes text,
  idempotency_key text,
  reverses_transaction_id uuid references transactions(id) on delete restrict,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint transactions_shipment_fk foreign key (shipment_id, broker_id)
    references shipments (id, broker_id) on delete restrict,
  constraint transactions_contact_fk foreign key (contact_id, broker_id)
    references contacts (id, broker_id) on delete restrict,
  constraint transactions_reversal_shape check (
    (kind = 'reversal' and reverses_transaction_id is not null)
    or (kind <> 'reversal' and reverses_transaction_id is null)
  )
);

create index if not exists transactions_broker_date_idx
  on transactions (broker_id, payment_date desc, created_at desc);
create index if not exists transactions_shipment_idx on transactions (broker_id, shipment_id);
create index if not exists transactions_contact_idx on transactions (broker_id, contact_id);
create unique index if not exists transactions_idempotency_key
  on transactions (broker_id, idempotency_key)
  where idempotency_key is not null;
create unique index if not exists transactions_one_reversal
  on transactions (reverses_transaction_id)
  where reverses_transaction_id is not null;

create or replace function app.finance_check_transaction() returns trigger
language plpgsql as $$
declare
  v_shipment shipments;
  v_agreed bigint;
  v_total bigint;
  v_target transactions;
begin
  select * into v_shipment
  from shipments
  where id = new.shipment_id and broker_id = new.broker_id
  for update;

  if not found then
    raise exception 'The shipment does not exist for this business.' using errcode = '23503';
  end if;

  if v_shipment.status = 'cancelled' then
    raise exception 'You cannot record a payment on a cancelled shipment.' using errcode = '23514';
  end if;

  if new.direction = 'money_in' then
    if new.contact_id <> v_shipment.dealer_contact_id then
      raise exception 'Money received must come from the dealer of this shipment.' using errcode = '23514';
    end if;
    v_agreed := v_shipment.dealer_freight_paise;
  else
    if new.contact_id <> v_shipment.truck_owner_contact_id then
      raise exception 'Money paid must go to the truck owner of this shipment.' using errcode = '23514';
    end if;
    v_agreed := v_shipment.truck_owner_freight_paise;
  end if;

  if new.kind = 'reversal' then
    select * into v_target
    from transactions
    where id = new.reverses_transaction_id and broker_id = new.broker_id;

    if not found then
      raise exception 'The transaction to reverse does not exist.' using errcode = '23503';
    end if;
    if v_target.kind = 'reversal' then
      raise exception 'A reversal cannot itself be reversed. Record a new payment instead.' using errcode = '23514';
    end if;
    if v_target.shipment_id <> new.shipment_id
       or v_target.contact_id <> new.contact_id
       or v_target.direction <> new.direction
       or v_target.amount_paise <> new.amount_paise then
      raise exception 'A reversal must mirror the original transaction exactly.' using errcode = '23514';
    end if;
  else
    select coalesce(sum(t.amount_paise), 0) into v_total
    from transactions t
    where t.shipment_id = new.shipment_id
      and t.direction = new.direction
      and t.kind in ('payment', 'adjustment')
      and not exists (
        select 1 from transactions r where r.reverses_transaction_id = t.id
      );

    if new.kind = 'payment' and v_total + new.amount_paise > v_agreed then
      raise exception
        'This payment exceeds the agreed amount. Agreed: % paise. Already recorded: % paise. This payment: % paise. Use an adjustment with a note if this is intentional.',
        v_agreed, v_total, new.amount_paise
        using errcode = '23514';
    end if;

    if new.kind = 'adjustment' and (new.notes is null or length(btrim(new.notes)) = 0) then
      raise exception 'An adjustment must include a note that explains it.' using errcode = '23514';
    end if;
  end if;

  new.created_by := coalesce(app.current_user_id(), new.created_by);
  return new;
end $$;

drop trigger if exists finance_check_transaction on transactions;
create trigger finance_check_transaction before insert on transactions
  for each row execute function app.finance_check_transaction();

-- Financial history is immutable. No UPDATE, no DELETE.
create or replace function app.finance_block_ledger_change() returns trigger
language plpgsql as $$
begin
  raise exception 'Financial transactions cannot be changed or deleted. Record a reversal and a new entry instead.'
    using errcode = '42501';
end $$;

drop trigger if exists finance_block_ledger_update on transactions;
create trigger finance_block_ledger_update before update on transactions
  for each row execute function app.finance_block_ledger_change();

drop trigger if exists finance_block_ledger_delete on transactions;
create trigger finance_block_ledger_delete before delete on transactions
  for each row execute function app.finance_block_ledger_change();

-- ---------------------------------------------------------------------------
-- Balance calculation (single definition used by every service).
-- "Valid" = payment or adjustment, with no reversal pointing at it.
-- Runs as the calling user, so RLS still applies.
-- ---------------------------------------------------------------------------
create or replace function app.shipment_balance(p_shipment_id uuid)
returns table (
  shipment_id uuid,
  broker_id uuid,
  dealer_freight_paise bigint,
  truck_owner_freight_paise bigint,
  gross_difference_paise bigint,
  dealer_received_paise bigint,
  truck_owner_paid_paise bigint,
  dealer_outstanding_paise bigint,
  truck_owner_outstanding_paise bigint,
  dealer_initial_paise bigint,
  dealer_remaining_paise bigint,
  truck_owner_initial_paise bigint,
  truck_owner_remaining_paise bigint
)
language sql stable as $$
  select
    s.id,
    s.broker_id,
    s.dealer_freight_paise,
    s.truck_owner_freight_paise,
    s.dealer_freight_paise - s.truck_owner_freight_paise,
    coalesce(pay.received, 0),
    coalesce(pay.paid, 0),
    s.dealer_freight_paise - coalesce(pay.received, 0),
    s.truck_owner_freight_paise - coalesce(pay.paid, 0),
    round(s.dealer_freight_paise::numeric * s.dealer_initial_percent / 100)::bigint,
    s.dealer_freight_paise - round(s.dealer_freight_paise::numeric * s.dealer_initial_percent / 100)::bigint,
    round(s.truck_owner_freight_paise::numeric * s.truck_owner_initial_percent / 100)::bigint,
    s.truck_owner_freight_paise - round(s.truck_owner_freight_paise::numeric * s.truck_owner_initial_percent / 100)::bigint
  from shipments s
  left join lateral (
    select
      sum(case when t.direction = 'money_in' then t.amount_paise else 0 end) as received,
      sum(case when t.direction = 'money_out' then t.amount_paise else 0 end) as paid
    from transactions t
    where t.shipment_id = s.id
      and t.kind in ('payment', 'adjustment')
      and not exists (
        select 1 from transactions r where r.reverses_transaction_id = t.id
      )
  ) pay on true
  where s.id = p_shipment_id
$$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table brokers enable row level security;
alter table contacts enable row level security;
alter table trucks enable row level security;
alter table shipments enable row level security;
alter table payment_milestones enable row level security;
alter table transactions enable row level security;

drop policy if exists brokers_select on brokers;
create policy brokers_select on brokers for select to authenticated
  using (app.is_org_member(id));

drop policy if exists brokers_insert on brokers;
create policy brokers_insert on brokers for insert to authenticated
  with check (app.is_org_admin(id));

drop policy if exists brokers_update on brokers;
create policy brokers_update on brokers for update to authenticated
  using (app.can_write(id)) with check (app.can_write(id));

do $$
declare
  t text;
begin
  foreach t in array array['contacts', 'trucks', 'shipments', 'payment_milestones'] loop
    execute format('drop policy if exists %I on %I', t || '_select', t);
    execute format(
      'create policy %I on %I for select to authenticated using (app.is_org_member(broker_id))',
      t || '_select', t);

    execute format('drop policy if exists %I on %I', t || '_insert', t);
    execute format(
      'create policy %I on %I for insert to authenticated with check (app.can_write(broker_id))',
      t || '_insert', t);

    execute format('drop policy if exists %I on %I', t || '_update', t);
    execute format(
      'create policy %I on %I for update to authenticated using (app.can_write(broker_id)) with check (app.can_write(broker_id))',
      t || '_update', t);

    execute format('drop policy if exists %I on %I', t || '_delete', t);
    execute format(
      'create policy %I on %I for delete to authenticated using (app.can_write(broker_id))',
      t || '_delete', t);
  end loop;
end $$;

-- The ledger is read + append only. There is deliberately no update or delete policy.
drop policy if exists transactions_select on transactions;
create policy transactions_select on transactions for select to authenticated
  using (app.is_org_member(broker_id));

drop policy if exists transactions_insert on transactions;
create policy transactions_insert on transactions for insert to authenticated
  with check (app.can_write(broker_id));

-- ---------------------------------------------------------------------------
-- Privileges for the `authenticated` role (new tables need their own grants).
-- ---------------------------------------------------------------------------
grant usage on schema public, app to authenticated;
grant select, insert, update on brokers to authenticated;
grant select, insert, update, delete on contacts to authenticated;
grant select, insert, update, delete on trucks to authenticated;
grant select, insert, update, delete on shipments to authenticated;
grant select, insert, update, delete on payment_milestones to authenticated;
grant select, insert on transactions to authenticated;
grant execute on function app.shipment_balance(uuid) to authenticated;
