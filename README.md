# Fleet Fuel Intelligence

> **Transport broker finance module (backend) — added.**
> The repository now also contains the money side of the product: brokers,
> contacts (dealer / truck owner / both), trucks, shipments, configurable
> payment milestones, an append-only INR ledger in integer paise, outstanding
> balances, dashboard totals and CSV export. It reuses this project's Postgres,
> RLS and session layer. Migration: `supabase/migrations/0003_finance.sql`.
> Code: `lib/finance/`, routes: `app/api/finance/`. Migrations:
> `0003_finance.sql`, `0004_shipment_guard.sql` and
> `0005_finance_production.sql`.
> Documentation: **[docs/FINANCE.md](docs/FINANCE.md)** (backend),
> **[docs/FRONTEND_HANDOFF.md](docs/FRONTEND_HANDOFF.md)** (endpoint examples,
> setup and UI rules) and **[docs/PRODUCTION_SETUP.md](docs/PRODUCTION_SETUP.md)**
> (Supabase, RLS checks, backups). No finance screens are built yet and no
> Supabase project has been connected.

Remote fuel verification and fleet monitoring for truck brokers and fleet owners.
Built for the Gujarat market: old trucks, mixed hardware, no assumptions about CAN
bus, OBD, ECU or a particular GPS vendor.

**The core idea:** distance travelled must be connected to fuel consumed.

```
expected litres = distance travelled ÷ vehicle's expected mileage (km/l)
actual litres   = opening fuel + fuel refuelled − closing fuel
difference      = actual − expected        (positive = more diesel used than explained)
```

Everything else — GPS ingestion, fuel sensors, refuelling receipts, alerts — exists to
make those three numbers trustworthy.

---

## Phase 1 status

This repository is the Phase 1 foundation: working software, not a prototype.

| Capability | State |
| --- | --- |
| Authentication (email + password, signed session) | ✅ working |
| Organisation creation, team roles, tenant isolation (Postgres RLS) | ✅ working, tested |
| Vehicle management (make, model, year, tank, mileage, driver, hardware) | ✅ working |
| Driver management and vehicle assignment | ✅ working |
| Manual fuel readings, manual trips, odometer | ✅ working |
| Simulated telemetry for vehicles with no hardware | ✅ working, clearly labelled |
| Fuel Intelligence engine (expected vs actual, per day/week/month) | ✅ working, unit tested |
| Refuelling record + automatic quantity verification | ✅ working |
| Anomaly detection (8 rule families) + alert workflow | ✅ working |
| Dashboard, live map, reports | ✅ working, all figures read from the database |
| GPS ingestion API (vendor-neutral) | ✅ endpoint working — no live vendor adapter yet |
| Fuel sensor ingestion API | ✅ endpoint working — no physical sensor driver yet |
| Embedding real GPS vendor APIs (Teltonika, Concox, fleet-provider REST) | ⏳ Phase 2 (interface ready) |
| Sensor protocol adapters, calibration UI | ⏳ Phase 3 |
| Notification delivery (SMS/WhatsApp), PDF reports | ⏳ later phase |

Nothing is faked: simulated data is tagged `simulated`, manual data is tagged `manual`,
and only sensor readings at both ends of a period produce a `verified` consumption record.

---

## Quick start

```bash
npm install
npm run seed     # creates the demo fleet (10 days of simulated telemetry)
npm run dev      # http://127.0.0.1:3000
```

Demo sign-in:

```
email:    demo@fleetfuel.local
password: password123
```

Rebuild the demo database from scratch:

```bash
npm run db:reset
```

### Checks

```bash
npm run typecheck   # TypeScript
npm test            # domain engine + RLS + finance module tests
npm run build       # production build
```

---

## Technology

| Layer | Choice | Why |
| --- | --- | --- |
| Frontend | Next.js (App Router) + TypeScript + Tailwind CSS | Server-rendered, fast on office desktops and phones |
| Backend | Next.js server actions + route handlers | One deployable, no separate API server to operate |
| Database | PostgreSQL (Supabase-compatible schema) | Row Level Security gives tenant isolation in the database itself |
| Charts | Recharts | Maintained, works with the App Router |
| Maps | Leaflet + OpenStreetMap behind a wrapper component | Provider-independent; swap tiles without touching data |
| Auth | Local scrypt + signed cookie; Supabase Auth adapter included | Runs today; switches with `AUTH_PROVIDER=supabase` |

### Database drivers

The app speaks **plain PostgreSQL** through one connection layer
(`lib/db/connection.ts`):

- **Local (default):** an embedded Postgres (PGlite) stored in `.data/pglite`. No
  Docker, no server install, same schema and same migrations.
- **Production:** set `DATABASE_URL` to a Supabase project (or any Postgres) and the
  identical queries, migrations and RLS policies run there.

That is why local behaviour matches production: it is the same engine, the same SQL.

---

## Project layout

```
app/                     Next.js routes
  (dash)/                authenticated application shell + pages
  api/ingest/            device ingestion endpoints (GPS, fuel)
  api/health/            database health probe
  auth-actions.ts        sign in / sign up / sign out
lib/
  domain/                pure calculation engine (no DB, no UI) — unit tested
  db/                    connection, migrations runner, row mapping
  auth/                  provider, session cookie, request context
  services/              use cases: vehicles, drivers, telemetry, refuelling,
                         intelligence, anomalies, dashboard, devices
  validation.ts          Zod schemas shared by actions and APIs
components/              UI primitives, charts, map
supabase/migrations/     the schema + RLS policies (source of truth)
scripts/seed.ts          demo fleet generator
docs/ARCHITECTURE.md     data model, formulas, API contract, phase plan
```

---

## Environment variables

See `.env.example`. Secrets are read on the server only and never exposed to the
browser bundle.

| Variable | Purpose |
| --- | --- |
| `AUTH_SECRET` | Signs the session cookie. Required in production. |
| `DATABASE_URL` | Postgres / Supabase connection string. Empty = embedded local Postgres. |
| `AUTH_PROVIDER` | `local` (default) or `supabase`. |

---

## Decisions that need your approval before Phase 2

1. **Hosting.** I recommend Supabase (database + auth + storage for receipt photos)
   with the Next.js app deployed to Vercel or Cloudflare. Creating that project needs
   your account and credentials — I have not created any external account.
2. **Receipt photographs.** The refuelling record stores a receipt *link* today.
   Storing images requires object storage (Supabase Storage) — approve and I will add it.
3. **Driver attribution.** Alerts are attached to the vehicle and, where known, the
   driver. A firm policy on what an alert means for a driver should be yours, not mine;
   the software deliberately stops at "investigate".
4. **Pilot data.** Phase 5 needs 5–10 trucks with real GPS/sensor hardware. Which
   vendor's API do those trucks use? That decides the first adapter I build.
5. **Distance source precedence.** Current rule: a period's distance comes from GPS when
   GPS pings exist, otherwise from logged trips (never both, to avoid double counting).
   Confirm this matches how you reconcile with drivers today.

---

## Honest limitations (Phase 1)

- No real GPS or sensor vendor is connected yet; ingestion is exercised with the
  documented HTTP contract and simulated data.
- Receipt upload stores a link, not a file.
- Team invitations are not built: the first user of an organisation is its owner.
- Notifications are stored in the database and shown as alerts; no SMS/WhatsApp yet.
- No PDF export yet.
