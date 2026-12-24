-- =============================================================================
-- 0010_expenses.sql — Business expenses (diesel, driver, maintenance, toll…)
--
-- A new table only. No existing table, policy or grant is changed here.
-- Rows belong to one broker account and follow the same rules as shipments:
-- read for every member, write for owners and staff.
-- Money is integer paise (bigint).
-- =============================================================================

create table if not exists expenses (
  id uuid primary key default gen_random_uuid(),
  broker_id uuid not null references brokers(id) on delete cascade,
  category text not null,
  amount_paise bigint not null,
  spent_on date not null default current_date,
  paid_to text,
  truck_id uuid,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expenses_id_broker_key unique (id, broker_id),
  constraint expenses_amount_positive check (amount_paise > 0),
  constraint expenses_category_valid check (
    category in ('diesel', 'driver', 'maintenance', 'toll', 'office', 'other')
  ),
  constraint expenses_truck_fk foreign key (truck_id, broker_id)
    references trucks (id, broker_id) on delete restrict
);

create index if not exists expenses_broker_date_idx on expenses (broker_id, spent_on desc);
create index if not exists expenses_broker_category_idx on expenses (broker_id, category);

drop trigger if exists set_updated_at on expenses;
create trigger set_updated_at before update on expenses
  for each row execute function app.set_updated_at();

alter table expenses enable row level security;

drop policy if exists expenses_select on expenses;
create policy expenses_select on expenses for select to authenticated
  using (app.is_org_member(broker_id));

drop policy if exists expenses_insert on expenses;
create policy expenses_insert on expenses for insert to authenticated
  with check (app.can_write(broker_id));

drop policy if exists expenses_update on expenses;
create policy expenses_update on expenses for update to authenticated
  using (app.can_write(broker_id)) with check (app.can_write(broker_id));

drop policy if exists expenses_delete on expenses;
create policy expenses_delete on expenses for delete to authenticated
  using (app.can_write(broker_id));

grant select, insert, update, delete on expenses to authenticated;
