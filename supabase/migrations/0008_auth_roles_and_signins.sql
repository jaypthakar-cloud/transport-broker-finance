-- Access roles and authentication audit records.

do $$ begin
  if exists (
    select 1 from pg_enum e join pg_type t on t.oid = e.enumtypid
    where t.typname = 'org_role' and e.enumlabel = 'manager'
  ) then
    alter type org_role rename value 'manager' to 'staff';
  end if;
end $$;

create or replace function app.can_write(p_org uuid) returns boolean
language sql stable security definer set search_path = public, app as $$
  select coalesce(app.org_role(p_org) in ('owner','staff'), false)
$$;

drop policy if exists organizations_update on organizations;
create policy organizations_update on organizations for update to authenticated
  using (app.is_org_admin(id)) with check (app.is_org_admin(id));

drop policy if exists brokers_update on brokers;
create policy brokers_update on brokers for update to authenticated
  using (app.is_org_admin(id)) with check (app.is_org_admin(id));

create table if not exists auth.login_attempt_counters (
  email text primary key,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists auth.sign_in_attempts (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  user_id uuid,
  attempted_at timestamptz not null default now(),
  success boolean not null,
  result text not null check (result in ('success', 'bad_password', 'locked'))
);

create index if not exists sign_in_attempts_time_idx
  on auth.sign_in_attempts (attempted_at desc);
create index if not exists sign_in_attempts_user_time_idx
  on auth.sign_in_attempts (user_id, attempted_at desc);

alter table auth.login_attempt_counters enable row level security;
alter table auth.sign_in_attempts enable row level security;
revoke all on auth.login_attempt_counters from authenticated;
revoke all on auth.sign_in_attempts from authenticated;
