-- Team lists need member emails. The `auth` schema is owned by the auth service
-- and is not readable by the application role (on Supabase it is not readable by
-- `authenticated` at all), so the public profile mirrors the email.

alter table profiles add column if not exists email text;

update profiles p
set email = u.email
from auth.users u
where u.id = p.id and p.email is null;

create index if not exists profiles_email_idx on profiles(email);
