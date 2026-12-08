-- =============================================================================
-- 0001_init.sql — Core schema for the Transport Fuel Intelligence platform
--
-- Runs unchanged on Supabase Postgres and on the embedded Postgres used for
-- local development (PGlite). Nothing here depends on a truck manufacturer,
-- GPS vendor or sensor model.
--
-- Design notes:
--  * Every business row carries org_id. Row Level Security isolates tenants.
--  * app.current_user_id() is set per-transaction by the server (see
--    lib/db/connection.ts) exactly the way Supabase sets request.jwt.claims.
--  * Measurements are `double precision`; money is numeric(12,2).
-- =============================================================================

create schema if not exists app;
create schema if not exists auth;

-- Helper functions below reference tables created further down; postpone body
-- validation until the end of this script (same approach pg_dump uses).
set check_function_bodies = false;

-- Supabase already ships auth.users. Locally we create the minimal shape the
-- app depends on, so foreign keys resolve identically in both environments.
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  created_at timestamptz not null default now()
);

-- Local password credentials. In a Supabase deployment Supabase Auth owns
-- passwords and this table simply stays empty.
create table if not exists auth.local_credentials (
  user_id uuid primary key references auth.users(id) on delete cascade,
  password_hash text not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Enumerated domains
-- ---------------------------------------------------------------------------
do $$ begin
  create type vehicle_category as enum ('lcv','mcv','hcv','trailer','tanker','tipper','other');
exception when duplicate_object then null; end $$;

do $$ begin
  create type fuel_type as enum ('diesel','petrol','cng','lpg','electric','other');
exception when duplicate_object then null; end $$;

do $$ begin
  create type vehicle_status as enum ('active','idle','offline','maintenance','inactive');
exception when duplicate_object then null; end $$;

do $$ begin
  create type driver_status as enum ('available','on_trip','inactive');
exception when duplicate_object then null; end $$;

-- How a number reached the system. Never conflate these in the UI.
do $$ begin
  create type data_source as enum ('manual','simulated','gps_device','fuel_sensor','ecu');
exception when duplicate_object then null; end $$;

do $$ begin
  create type reading_quality as enum ('good','estimated','suspect','invalid');
exception when duplicate_object then null; end $$;

do $$ begin
  create type refuel_status as enum ('pending_verification','verified','mismatch','rejected');
exception when duplicate_object then null; end $$;

do $$ begin
  create type anomaly_severity as enum ('low','medium','high','critical');
exception when duplicate_object then null; end $$;

do $$ begin
  create type anomaly_status as enum ('open','acknowledged','investigating','resolved','dismissed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type org_role as enum ('owner','manager','viewer');
exception when duplicate_object then null; end $$;

do $$ begin
  create type trip_status as enum ('in_progress','completed','abandoned');
exception when duplicate_object then null; end $$;

do $$ begin
  create type consumption_period as enum ('trip','day','week','month');
exception when duplicate_object then null; end $$;

do $$ begin
  create type consumption_quality as enum ('verified','estimated','insufficient');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Helper functions used by RLS policies
-- ---------------------------------------------------------------------------
create or replace function app.current_user_id() returns uuid
language sql stable as $$
  select nullif(current_setting('app.user_id', true), '')::uuid
$$;

create or replace function app.is_org_member(p_org uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select exists (
    select 1 from organization_members m
    where m.org_id = p_org and m.user_id = app.current_user_id()
  )
$$;

create or replace function app.org_role(p_org uuid) returns org_role
language sql stable security definer set search_path = public, app as $$
  select m.role from organization_members m
  where m.org_id = p_org and m.user_id = app.current_user_id()
  limit 1
$$;

-- Write access = owner or manager. Viewers see everything, change nothing.
create or replace function app.can_write(p_org uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.org_role(p_org) in ('owner','manager'), false)
$$;

create or replace function app.is_org_admin(p_org uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.org_role(p_org) = 'owner', false)
$$;

create or replace function app.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- Organisations and membership
-- ---------------------------------------------------------------------------
create table if not exists organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 1),
  legal_name text,
  gstin text,
  city text,
  state text,
  contact_phone text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists organization_members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role org_role not null default 'owner',
  created_at timestamptz not null default now(),
  unique (org_id, user_id)
);
create index if not exists organization_members_user_idx on organization_members(user_id);

-- ---------------------------------------------------------------------------
-- Drivers (before vehicles, which reference the assigned driver)
-- ---------------------------------------------------------------------------
create table if not exists drivers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  name text not null check (length(trim(name)) > 0),
  contact_number text not null,
  license_number text,
  status driver_status not null default 'available',
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists drivers_org_idx on drivers(org_id);

-- ---------------------------------------------------------------------------
-- Vehicles. A vehicle is fully usable with no GPS and no fuel sensor.
-- ---------------------------------------------------------------------------
create table if not exists vehicles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  registration_number text not null,
  manufacturer text,
  model text,
  manufacturing_year integer check (manufacturing_year is null or manufacturing_year between 1980 and 2100),
  category vehicle_category not null default 'hcv',
  fuel_type fuel_type not null default 'diesel',
  tank_capacity_litres double precision check (tank_capacity_litres is null or tank_capacity_litres > 0),
  expected_mileage_kmpl double precision check (expected_mileage_kmpl is null or expected_mileage_kmpl > 0),
  assigned_driver_id uuid references drivers(id) on delete set null,
  status vehicle_status not null default 'active',
  odometer_km double precision check (odometer_km is null or odometer_km >= 0),
  last_lat double precision,
  last_lng double precision,
  last_location_at timestamptz,
  last_seen_at timestamptz,
  is_active boolean not null default true,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, registration_number)
);
create index if not exists vehicles_org_idx on vehicles(org_id);
create index if not exists vehicles_driver_idx on vehicles(assigned_driver_id);

-- ---------------------------------------------------------------------------
-- Hardware registry: GPS devices and fuel sensors. Hardware is optional and
-- vendor-neutral; `provider` + `protocol` are free text so new vendors need no
-- migration. api_key_hash authenticates device ingestion.
-- ---------------------------------------------------------------------------
create table if not exists gps_devices (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  vehicle_id uuid references vehicles(id) on delete set null,
  provider text not null default 'manual',
  external_id text not null,
  device_model text,
  protocol text not null default 'http_push',
  is_active boolean not null default true,
  connectivity_status text not null default 'unknown',
  last_communication_at timestamptz,
  api_key_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, provider, external_id)
);
create index if not exists gps_devices_org_idx on gps_devices(org_id);
create index if not exists gps_devices_vehicle_idx on gps_devices(vehicle_id);
create unique index if not exists gps_devices_api_key_idx on gps_devices(api_key_hash) where api_key_hash is not null;

create table if not exists fuel_sensors (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  vehicle_id uuid references vehicles(id) on delete set null,
  sensor_type text not null default 'capacitive',
  external_id text not null,
  protocol text not null default 'http_push',
  calibration jsonb not null default '{}'::jsonb,
  is_active boolean not null default true,
  connectivity_status text not null default 'unknown',
  last_communication_at timestamptz,
  api_key_hash text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (org_id, external_id)
);
create index if not exists fuel_sensors_org_idx on fuel_sensors(org_id);
create index if not exists fuel_sensors_vehicle_idx on fuel_sensors(vehicle_id);
create unique index if not exists fuel_sensors_api_key_idx on fuel_sensors(api_key_hash) where api_key_hash is not null;

-- ---------------------------------------------------------------------------
-- Trips
-- ---------------------------------------------------------------------------
create table if not exists trips (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  vehicle_id uuid not null references vehicles(id) on delete cascade,
  driver_id uuid references drivers(id) on delete set null,
  started_at timestamptz not null,
  ended_at timestamptz,
  start_location text,
  end_location text,
  distance_km double precision not null default 0 check (distance_km >= 0),
  status trip_status not null default 'in_progress',
  data_source data_source not null default 'manual',
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at)
);
create index if not exists trips_vehicle_idx on trips(vehicle_id, started_at desc);
create index if not exists trips_org_idx on trips(org_id, started_at desc);

-- ---------------------------------------------------------------------------
-- Telemetry: GPS pings and fuel-level readings
-- ---------------------------------------------------------------------------
create table if not exists gps_readings (
  id bigserial primary key,
  org_id uuid not null references organizations(id) on delete cascade,
  vehicle_id uuid not null references vehicles(id) on delete cascade,
  device_id uuid references gps_devices(id) on delete set null,
  trip_id uuid references trips(id) on delete set null,
  recorded_at timestamptz not null,
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  speed_kmh double precision check (speed_kmh is null or speed_kmh >= 0),
  heading double precision,
  odometer_km double precision check (odometer_km is null or odometer_km >= 0),
  accuracy_m double precision,
  distance_delta_km double precision not null default 0 check (distance_delta_km >= 0),
  source data_source not null default 'gps_device',
  quality reading_quality not null default 'good',
  created_at timestamptz not null default now()
);
create unique index if not exists gps_readings_dedupe_idx on gps_readings(vehicle_id, recorded_at);
create index if not exists gps_readings_vehicle_time_idx on gps_readings(vehicle_id, recorded_at desc);
create index if not exists gps_readings_org_time_idx on gps_readings(org_id, recorded_at desc);

create table if not exists fuel_readings (
  id bigserial primary key,
  org_id uuid not null references organizations(id) on delete cascade,
  vehicle_id uuid not null references vehicles(id) on delete cascade,
  sensor_id uuid references fuel_sensors(id) on delete set null,
  trip_id uuid references trips(id) on delete set null,
  recorded_at timestamptz not null,
  fuel_litres double precision check (fuel_litres is null or fuel_litres >= 0),
  tank_percentage double precision check (tank_percentage is null or (tank_percentage >= 0 and tank_percentage <= 100)),
  temperature_c double precision,
  source data_source not null default 'manual',
  quality reading_quality not null default 'good',
  notes text,
  created_at timestamptz not null default now()
);
create unique index if not exists fuel_readings_dedupe_idx on fuel_readings(vehicle_id, recorded_at, source);
create index if not exists fuel_readings_vehicle_time_idx on fuel_readings(vehicle_id, recorded_at desc);
create index if not exists fuel_readings_org_time_idx on fuel_readings(org_id, recorded_at desc);

-- ---------------------------------------------------------------------------
-- Refuelling events
-- ---------------------------------------------------------------------------
create table if not exists refuelling_events (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  vehicle_id uuid not null references vehicles(id) on delete cascade,
  driver_id uuid references drivers(id) on delete set null,
  occurred_at timestamptz not null,
  location_text text,
  latitude double precision,
  longitude double precision,
  claimed_litres double precision not null check (claimed_litres > 0),
  measured_litres double precision check (measured_litres is null or measured_litres >= 0),
  price_per_litre numeric(12,2) check (price_per_litre is null or price_per_litre >= 0),
  total_amount numeric(12,2) check (total_amount is null or total_amount >= 0),
  odometer_km double precision,
  receipt_url text,
  verification_status refuel_status not null default 'pending_verification',
  variance_litres double precision,
  variance_percent double precision,
  notes text,
  source data_source not null default 'manual',
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists refuelling_events_vehicle_idx on refuelling_events(vehicle_id, occurred_at desc);
create index if not exists refuelling_events_org_idx on refuelling_events(org_id, occurred_at desc);

-- ---------------------------------------------------------------------------
-- Computed fuel consumption per period (the Fuel Intelligence output table)
-- ---------------------------------------------------------------------------
create table if not exists fuel_consumption_records (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  vehicle_id uuid not null references vehicles(id) on delete cascade,
  trip_id uuid references trips(id) on delete set null,
  period_type consumption_period not null,
  period_start timestamptz not null,
  period_end timestamptz not null,
  distance_km double precision not null default 0,
  opening_litres double precision,
  fuel_added_litres double precision not null default 0,
  closing_litres double precision,
  expected_litres double precision,
  actual_litres double precision,
  variance_litres double precision,
  variance_percent double precision,
  expected_mileage_kmpl double precision,
  actual_mileage_kmpl double precision,
  quality consumption_quality not null default 'insufficient',
  readings_count integer not null default 0,
  computed_at timestamptz not null default now(),
  unique (vehicle_id, period_type, period_start)
);
create index if not exists fuel_consumption_org_idx on fuel_consumption_records(org_id, period_type, period_start desc);
create index if not exists fuel_consumption_vehicle_idx on fuel_consumption_records(vehicle_id, period_type, period_start desc);

-- ---------------------------------------------------------------------------
-- Anomalies (rule engine output; never a verdict on a driver)
-- ---------------------------------------------------------------------------
create table if not exists anomalies (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  vehicle_id uuid not null references vehicles(id) on delete cascade,
  driver_id uuid references drivers(id) on delete set null,
  trip_id uuid references trips(id) on delete set null,
  detected_at timestamptz not null default now(),
  occurred_at timestamptz not null,
  category text not null,
  severity anomaly_severity not null default 'medium',
  status anomaly_status not null default 'open',
  observed_value double precision,
  expected_value double precision,
  difference double precision,
  unit text,
  title text not null,
  message text not null,
  evidence jsonb not null default '{}'::jsonb,
  data_source data_source not null default 'manual',
  dedupe_key text not null,
  acknowledged_by uuid references auth.users(id) on delete set null,
  resolution_note text,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (org_id, dedupe_key)
);
create index if not exists anomalies_org_status_idx on anomalies(org_id, status, detected_at desc);
create index if not exists anomalies_vehicle_idx on anomalies(vehicle_id, occurred_at desc);

create table if not exists notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  anomaly_id uuid references anomalies(id) on delete cascade,
  title text not null,
  body text,
  severity anomaly_severity not null default 'medium',
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_org_idx on notifications(org_id, created_at desc);

create table if not exists device_health_logs (
  id bigserial primary key,
  org_id uuid not null references organizations(id) on delete cascade,
  vehicle_id uuid references vehicles(id) on delete cascade,
  device_type text not null check (device_type in ('gps','fuel_sensor')),
  device_id uuid,
  status text not null,
  last_seen_at timestamptz,
  gap_minutes double precision,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists device_health_org_idx on device_health_logs(org_id, created_at desc);

create table if not exists audit_logs (
  id bigserial primary key,
  org_id uuid not null references organizations(id) on delete cascade,
  user_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity text not null,
  entity_id uuid,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists audit_logs_org_idx on audit_logs(org_id, created_at desc);

-- ---------------------------------------------------------------------------
-- updated_at triggers
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  for t in select unnest(array[
    'organizations','profiles','drivers','vehicles','gps_devices','fuel_sensors',
    'trips','refuelling_events'
  ]) loop
    execute format('drop trigger if exists set_updated_at on %I', t);
    execute format(
      'create trigger set_updated_at before update on %I for each row execute function app.set_updated_at()', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Roles (Supabase ships these; local Postgres needs them before policies use them)
-- ---------------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------------
alter table organizations enable row level security;
alter table profiles enable row level security;
alter table organization_members enable row level security;
alter table drivers enable row level security;
alter table vehicles enable row level security;
alter table gps_devices enable row level security;
alter table fuel_sensors enable row level security;
alter table trips enable row level security;
alter table gps_readings enable row level security;
alter table fuel_readings enable row level security;
alter table refuelling_events enable row level security;
alter table fuel_consumption_records enable row level security;
alter table anomalies enable row level security;
alter table notifications enable row level security;
alter table device_health_logs enable row level security;
alter table audit_logs enable row level security;

-- organisations & membership
drop policy if exists organizations_select on organizations;
create policy organizations_select on organizations for select to authenticated
  using (app.is_org_member(id));
drop policy if exists organizations_update on organizations;
create policy organizations_update on organizations for update to authenticated
  using (app.can_write(id)) with check (app.can_write(id));

drop policy if exists profiles_select on profiles;
create policy profiles_select on profiles for select to authenticated
  using (id = app.current_user_id());
drop policy if exists profiles_update on profiles;
create policy profiles_update on profiles for update to authenticated
  using (id = app.current_user_id()) with check (id = app.current_user_id());

drop policy if exists organization_members_select on organization_members;
create policy organization_members_select on organization_members for select to authenticated
  using (user_id = app.current_user_id() or app.is_org_admin(org_id));
drop policy if exists organization_members_insert on organization_members;
create policy organization_members_insert on organization_members for insert to authenticated
  with check (app.is_org_admin(org_id));
drop policy if exists organization_members_update on organization_members;
create policy organization_members_update on organization_members for update to authenticated
  using (app.is_org_admin(org_id)) with check (app.is_org_admin(org_id));
drop policy if exists organization_members_delete on organization_members;
create policy organization_members_delete on organization_members for delete to authenticated
  using (app.is_org_admin(org_id) and user_id <> app.current_user_id());

-- Standard tenant-scoped tables: members read, writers write.
do $$
declare t text;
begin
  for t in select unnest(array[
    'drivers','vehicles','gps_devices','fuel_sensors','trips','gps_readings',
    'fuel_readings','refuelling_events','fuel_consumption_records','anomalies',
    'notifications','device_health_logs','audit_logs'
  ]) loop
    execute format('drop policy if exists %I on %I', t || '_select', t);
    execute format(
      'create policy %I on %I for select to authenticated using (app.is_org_member(org_id))',
      t || '_select', t);

    execute format('drop policy if exists %I on %I', t || '_insert', t);
    execute format(
      'create policy %I on %I for insert to authenticated with check (app.can_write(org_id))',
      t || '_insert', t);

    execute format('drop policy if exists %I on %I', t || '_update', t);
    execute format(
      'create policy %I on %I for update to authenticated using (app.can_write(org_id)) with check (app.can_write(org_id))',
      t || '_update', t);

    execute format('drop policy if exists %I on %I', t || '_delete', t);
    execute format(
      'create policy %I on %I for delete to authenticated using (app.can_write(org_id))',
      t || '_delete', t);
  end loop;
end $$;

grant usage on schema public, app to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Migration bookkeeping
create table if not exists app_migrations (
  id text primary key,
  applied_at timestamptz not null default now()
);
