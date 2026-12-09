# Production Setup — Supabase and PostgreSQL

This is the procedure to take the finance backend from the embedded local
database to a real Supabase (or other PostgreSQL) project, verify isolation, and
operate it safely.

**Honest status:** no Supabase project exists. No live connection, authenticated
browser request, deployment or concurrency run has been performed by this work.
Everything below is a procedure, not a report of a completed setup. Do not mark
these steps as done until you have actually run them.

---

## 1. Create the Supabase project

1. Sign in at <https://supabase.com/dashboard>.
2. **New project**: choose an organisation, name (for example
   `broker-finance-prod`), a strong database password, and the nearest region
   (Mumbai for Gujarat customers).
3. Wait until the database is ready.
4. Open **Project Settings → Database → Connection string**.
   - For a serverless host (Vercel), copy the **Session pooler** URI.
   - For a long-running Node host, the direct connection (port 5432) is also
     fine. Keep the connection count low.
5. Store the password in a password manager. Never put it in the repository.

Optional: create a separate project for staging. Never test against production.

---

## 2. Environment variables

Set these in the host (Vercel → Project → Settings → Environment Variables) and
in `.env.local` for local work:

| Variable | Value | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql://postgres.PROJECT:PASSWORD@aws-0-REGION.pooler.supabase.com:5432/postgres` | server-only; never `NEXT_PUBLIC_` |
| `AUTH_SECRET` | 32+ random bytes, e.g. `openssl rand -hex 32` | signs the session cookie |
| `DATABASE_SSL` | leave unset, or `disable` only for a local non-TLS server | |
| `AUTH_PROVIDER` | `local` (default) | change only if you also configure Supabase Auth |
| `NEXT_PUBLIC_SUPABASE_URL` | `https://PROJECT.supabase.co` | only for Supabase Auth |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | project anon key | only for Supabase Auth |

Never set or expose the **service role key**. This app talks to Postgres with
Row Level Security active and uses only the anon key for optional Supabase Auth.

Generate a production secret:

```bash
openssl rand -hex 32
```

Set `AUTH_SECRET` before the first production sign-in. Changing it signs
everyone out.

---

## 3. Apply migrations, in order

The migrations are plain SQL and are the source of truth:

| Order | File | What it creates |
| --- | --- | --- |
| 1 | `supabase/migrations/0001_init.sql` | auth users, organisations, memberships, RLS helpers, fuel/GPS tables |
| 2 | `supabase/migrations/0002_profile_email.sql` | profile email mirror |
| 3 | `supabase/migrations/0003_finance.sql` | brokers, contacts, trucks, shipments, milestones, transactions, policies, balance function |
| 4 | `supabase/migrations/0004_shipment_guard.sql` | freight/party guard after payments |
| 5 | `supabase/migrations/0005_finance_production.sql` | milestone reconciliation, no shipment delete, reversal on cancelled shipment |
| 6 | `supabase/migrations/0006_backend_readiness.sql` | truck-owner change guard, milestone total guard |

The app runs pending migrations automatically on first connection when
`DATABASE_URL` is set. For production, prefer applying them yourself before the
first request, so the web process does not need migration rights.

### Option A — Supabase CLI

```bash
npx supabase login
npx supabase link --project-ref <project-ref>
npx supabase db push
```

### Option B — SQL editor

Open **SQL Editor** and run the six files in the order above. Wait for each to
finish. Never run `0005` before `0003`.

### Verify

```sql
select id, applied_at from app_migrations order by id;
```

Expected: one row per migration file, in order.

Check the finance trigger exists:

```sql
select tgname from pg_trigger
where tgrelid = 'shipments'::regclass and not tgisinternal
order by tgname;
```

Expected names include `finance_validate_shipment`,
`finance_reconcile_milestones` and `finance_block_shipment_delete`.

### Rollback safety

- Every migration runs inside one transaction. A failure rolls the whole file
  back; the app stops instead of running a half-applied schema.
- There are no `down` migrations. To undo `0005` you must restore from a backup
  or write a reviewed reverse script. For that reason, take a backup before any
  migration on a database with real money records.
- Applying a migration twice is safe for tables (`if not exists`) but triggers
  and policies are dropped and recreated on purpose.

---

## 4. Verify Row Level Security

Run these checks in the SQL editor. Replace the UUIDs with two real users in two
different organisations. They must be executed as the `authenticated` role, the
same role the app uses.

```sql
-- 1. Confirm RLS is on for every finance table.
select relname, relrowsecurity
from pg_class
where relname in ('brokers','contacts','trucks','shipments',
                  'payment_milestones','transactions')
order by relname;
-- Every row must show relrowsecurity = true.

-- 2. Confirm there is no DELETE policy on transactions or shipments.
select tablename, policyname, cmd
from pg_policies
where schemaname = 'public'
  and tablename in ('transactions','shipments')
order by tablename, cmd;
-- transactions: SELECT and INSERT only.
-- shipments: SELECT, INSERT, UPDATE only.

-- 3. Cross-tenant read as broker B (set the same GUC the server sets).
begin;
select set_config('app.user_id', '<USER_B_UUID>', true);
set local role authenticated;
select count(*) from shipments where broker_id = '<BROKER_A_UUID>'; -- must be 0
rollback;

-- 4. Viewer cannot write.
begin;
select set_config('app.user_id', '<VIEWER_UUID>', true);
set local role authenticated;
insert into contacts (broker_id, name, phone, roles)
values ('<BROKER_A_UUID>', 'RLS Test', '9000000000', '{dealer}'); -- must fail
rollback;

-- 5. Ledger is immutable.
select set_config('app.user_id', '<OWNER_UUID>', true);
update transactions set amount_paise = 1 where id = '<TXN_ID>'; -- must fail
delete from transactions where id = '<TXN_ID>';                 -- must fail
```

The app sets `app.user_id` from the signed session and switches to
`authenticated` for every finance query. If check 3 returns anything but zero,
stop and fix the policies before going live.

Also verify in the dashboard: **Database → Tables** shows RLS enabled (green
shield) for the six finance tables.

---

## 5. Create the first business account and test a real flow

1. Deploy or run the app with the production `DATABASE_URL`.
2. Open `/register`. Create the owner account and business name. This creates the
   user, the organisation and the owner membership.
3. Sign in. Call `PUT /api/finance/broker` (the onboarding screen should do this)
   with owner name and phone. Without it, every finance route returns
   `400 Business setup is not complete.`
4. Create a dealer contact, a truck owner contact and a truck.
5. Create a shipment with dealer freight ₹1,00,000 and truck-owner freight
   ₹80,000.
6. Record ₹90,000 received from the dealer and ₹72,000 paid to the truck owner.
   Expected: dealer outstanding ₹10,000; truck-owner outstanding ₹8,000.
7. Open the dashboard and both outstanding lists.
8. Reverse the ₹90,000 payment. Expected: dealer outstanding returns to
   ₹1,00,000 and the reversed row stays visible.
9. Invite a second user as `viewer` (existing organisation member flow). Sign in
   as the viewer and confirm every write returns `403`.

To call the API from a terminal you need the session cookie. Sign in in the
browser, open DevTools → Application → Cookies, copy `ffi_session`, then:

```bash
curl -s https://YOUR-APP/api/finance/dashboard \
  -H "Cookie: ffi_session=PASTE"
```

Mutating calls also need `Content-Type: application/json` and should send an
`Origin` header equal to your site when your client is a browser. A terminal
client without `Origin` is allowed and still needs the cookie.

---

## 6. Backup and recovery

Supabase paid plans offer daily backups and point-in-time recovery (PITR).
Free projects do not. Treat this as a financial system:

- Enable PITR before the first real customer.
- Before every migration, take a manual backup or a database snapshot.
- Test a restore at least once. An untested backup is not a backup.
- Export the ledger monthly: `GET /api/finance/export?type=transactions` for a
  business, or `pg_dump` for the whole database.
- Keep export files encrypted and access-controlled; they contain customer names,
  phones and money records.
- Backups must cover the `auth` schema and `auth.local_credentials` if you use
  the local password provider. A database restore restores logins too.
- Restoring a backup undoes every payment after that point. Announce a freeze
  before any restore.

---

## 7. Deployment notes

- Vercel: set the environment variables above, deploy, and confirm
  `GET /api/health` reports `"database": "postgres"`. If it says
  `embedded-postgres`, `DATABASE_URL` is missing and data will not persist.
- The embedded database is for local development only. Serverless filesystems are
  ephemeral.
- Use the session pooler URI on serverless hosts and keep the pool small
  (`DATABASE_POOL_MAX`, default 5).
- Rate limiting is in memory per server instance (see `lib/finance/rate-limit.ts`).
  It protects one instance only.

  **Production recommendation.** This is safe only while one instance serves
  every request. Choose one of these before scaling to more than one instance:
  1. Run the API on a single always-on instance (or a single region with
     session affinity). Simple, but it limits capacity and gives no protection
     during a restart.
  2. Move the counters to a shared store that already exists in the deployment:
     a Redis instance (for example Upstash) with `INCR` + `EXPIRE`, or
     Postgres with one row per key and a timestamp window. No new service is
     needed if Redis is already provisioned.
  3. Put a rate limit in front of the app at the edge (Cloudflare, Vercel WAF,
     or the host's gateway), keyed by IP and session.

  Option 2 or 3 is needed for real protection. The in-memory limiter inside the
  app is a convenience, not a control.
- CSRF defence is `SameSite=Lax` plus an Origin / `Sec-Fetch-Site` check on
  mutations. Keep the API on the same origin as the frontend.
- Do not enable a wildcard CORS rule for `/api/finance/*`.

## 8. Real PostgreSQL concurrency test

The repository ships `lib/finance/__tests__/postgres-concurrency.test.ts`. It is
skipped unless `TEST_DATABASE_URL` points at a disposable database whose name
contains `test`. It drops and recreates the `public`, `app` and `auth` schemas.

```bash
TEST_DATABASE_URL=postgresql://postgres:pass@localhost:5432/broker_finance_test \
  npx vitest run lib/finance/__tests__/postgres-concurrency.test.ts
```

It checks three races on independent connections:

1. two different payment keys whose sum exceeds the agreed amount — one wins,
   one is rejected;
2. the same idempotency key in parallel — one row only;
3. a freight reduction below money already received — rejected.

**Result:** all five races pass on PostgreSQL 17.6 (portable local cluster).
The suite has not yet run against a Supabase project. Run it once on the
staging database before go-live. Never point it at production: the file drops
the `public`, `app` and `auth` schemas and refuses a database whose name does
not contain `test`.
