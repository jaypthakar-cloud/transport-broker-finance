# Backend Readiness Report

Branch: `feature/backend-readiness` (based on `main` at `b115d09`).
Pull request: #1. Nothing in this report was merged or deployed.

---

## 1. Audit findings

| Area | Result |
| --- | --- |
| Multi-tenant isolation | Holds. RLS on all six finance tables, session-derived broker, composite foreign keys, cross-broker tests pass. |
| Email/password authentication | Works. scrypt hashes, signed HttpOnly cookie, 7-day expiry. |
| Google authentication | Was missing. Now implemented through Supabase Auth. Not tested live. |
| Integer paise | Holds. `bigint` in the database, string parsing at the edge, no floats. |
| Separate receivables and payables | Holds. Separate columns, separate balance fields, separate dashboard totals. |
| Partial payments | Hold. Each payment is one row; overpayment is rejected under a row lock. |
| Idempotency | Holds. Unique `(broker_id, idempotency_key)`; a retry returns the first row. |
| Reversals | Hold. Append-only; reversed rows stay visible and stop counting. |
| Ledger immutability | Holds. Triggers reject UPDATE and DELETE for every role. |
| Freight reduction below money moved | Rejected by trigger 0004. |
| Milestone totals | Open milestones follow a freight change, but a manual amount edit could push a side above the freight. Guard added in `0006`. |
| Truck owner change after shipments | Allowed, and it could break the shipment/truck-owner relationship. Guard added in `0006`. |
| Rate limiting | In memory per instance. Not suitable for several instances. |
| Real-PostgreSQL concurrency | Not executed. No PostgreSQL server or Docker on this machine. |

A separate defect was found and fixed: `truckUpdateSchema` required
`registrationNumber` on every PATCH, so a partial truck update (including an
owner change) failed validation with "Required" before it reached any guard.

---

## 2. Changes implemented

1. `supabase/migrations/0006_backend_readiness.sql`
   - `finance_guard_truck_owner`: a truck used by any shipment cannot change
     owner. History is never rewritten; create a second truck instead.
   - `finance_check_milestone_total`: deferred constraint trigger. Non-cancelled
     milestone amounts on one side cannot exceed the agreed freight. Deferred to
     commit so the 0005 reconciliation can rewrite several rows in one statement.
   - The trigger now branches on `TG_OP` and reads `OLD` on DELETE. The first
     version read `NEW.id`, which is not assigned during a DELETE, so deleting a
     milestone (or cascading through it) raised an error. INSERT and UPDATE are
     unchanged; the total rule is the same.
2. `lib/finance/trucks.ts`: a clear `400` before the database guard runs.
3. `lib/finance/schemas.ts`: `truckUpdateSchema` is now truly partial.
4. Google sign-in: `app/auth/google/route.ts`, `app/auth/callback/route.ts`,
   `lib/auth/supabase-server.ts`, exported `bootstrapUser`.
5. Login and register pages show "Continue with Google" only when Supabase Auth
   is configured. Email/password is unchanged.
6. `lib/finance/__tests__/postgres-concurrency.test.ts`: one shipment per test,
   so a payment in one test cannot change another test's balance. Test 3 now
   races a real uncommitted payment against a freight edit.
7. `lib/finance/__tests__/backend-readiness.test.ts`: 12 tests. They cover the
   truck-owner guard, the milestone cap, single and repeated milestone deletes,
   organisation cascade, a refused organisation delete with financial history,
   clean rollback and a bad total at commit.
8. Docs: `docs/GOOGLE_AUTH.md`, plus updates to `FRONTEND_HANDOFF.md` and
   `PRODUCTION_SETUP.md`.

---

## 3. Google authentication status

Implemented, **not operational until tested**. It needs a Supabase project with
the Google provider enabled and Google Cloud OAuth credentials. Neither exists
here. Exact steps: `docs/GOOGLE_AUTH.md`.

Flow: `/auth/google` → Supabase → Google → `/auth/callback` → code exchange →
membership check → `/overview`.

Security: PKCE, cookie session, membership resolved from the user id only. A
returning user keeps their existing organisation. No live project was touched.

---

## 4. Truck-owner protection status

Done and tested. Any shipment that references the truck blocks an owner change,
regardless of shipment status. The rule is enforced in the database and gives a
clear API error. A truck with no shipments can still change owner.

Limitation: to move a used truck to a new owner, create a second truck. The
history of the old truck stays correct.

---

## 5. Milestone consistency

- Dealer and truck-owner milestones are separate (`side` column, separate rows).
- Percentages are configurable at shipment creation only (default 90 / 10); each
  pair must total 100.
- No delivery condition is hardcoded. Milestones are documentation; balances come
  from transactions.
- A freight change rebalances open milestones to add up exactly to the new
  freight. Completed amounts stay frozen. If every milestone on a side is closed,
  the change is refused.
- New: milestone amounts on a side can never exceed the freight.
- Deleting a milestone is allowed for an `owner` or `manager` (no API route does
  it today). The delete path is now safe: the remaining milestones are
  re-checked against the freight, and a failed check rolls the whole
  transaction back.
- Limitation: the stored percentage is the creation-time agreement. After a
  freight change, amounts are authoritative and the percentage may no longer
  multiply exactly to the new amount. Clearing a side with a cancelled milestone
  can leave the total below the freight by design. Neither affects balances.

---

## 6. Concurrency test results

**Executed. 5 passed, 0 failed, 0 skipped.**

Environment: PostgreSQL **17.6** (official EnterpriseDB Windows binaries), run
portable from a temporary folder. No installer, no Windows service, no admin
rights. Cluster at `127.0.0.1:55432`, database `broker_finance_test`, trust
authentication for the local `postgres` user only. The folder was deleted after
the run.

Migrations applied by the test: `0001_init.sql`, `0002_profile_email.sql`,
`0003_finance.sql`, `0004_shipment_guard.sql`, `0005_finance_production.sql`,
`0006_backend_readiness.sql`.

| # | Test | Result |
| --- | --- | --- |
| 1 | Two keys whose sum exceeds the freight | pass — one committed, one rejected with the overpayment error, ledger holds 60,00,000 paise |
| 2 | Same idempotency key in parallel | pass — one row |
| 3 | Freight reduction while a payment is in flight | pass — the edit blocked on the shipment lock, then was rejected after the payment committed; freight unchanged |
| 4 | Two parallel freight updates | pass — milestones equal the final freight |
| 5 | Rolled-back payment | pass — no ledger row, balance unchanged |

First run found one real problem, in the test file: all five tests shared one
shipment, so test 1's payment made test 3's setup fail. Each test now creates
its own shipment, and test 3 opens a real lock race (an uncommitted payment, an
edit that blocks, then a commit). No financial logic was changed to make a test
pass.

Re-run the suite with:

```bash
TEST_DATABASE_URL=postgresql://user:pass@host:5432/broker_finance_test \
  npx vitest run lib/finance/__tests__/postgres-concurrency.test.ts
```

The file still refuses to run unless the database name contains `test`, because
it drops the `public`, `app` and `auth` schemas.

---

## 7. API compatibility

All 15 finance routes were re-read against `docs/FRONTEND_HANDOFF.md`. The
contract matches: paths, methods, pagination, money in paise, date formats,
error shapes and status codes. No endpoint needed a contract change. Two rules
were added to the doc (truck owner lock, milestone cap); no response shape
changed.

| Frontend need | Endpoint | State |
| --- | --- | --- |
| Dashboard | `GET /api/finance/dashboard` | ready |
| Contacts | `/api/finance/contacts` (+ `/:id`, `/:id/account`, `/import`) | ready |
| Trucks | `/api/finance/trucks` (+ `/:id`) | ready, partial PATCH fixed |
| Shipments | `/api/finance/shipments` (+ `/:id`) | ready |
| Payments received | `POST /api/finance/payments` (`money_in`) | ready |
| Payments made | `POST /api/finance/payments` (`money_out`) | ready |
| Partial payments | same endpoint, repeated with new keys | ready |
| Payment history | `GET /api/finance/payments` | ready |
| Receivables | `GET /api/finance/outstanding?side=receive` | ready |
| Payables | `GET /api/finance/outstanding?side=pay` | ready |
| Shipment history | `GET /api/finance/shipments/:id` (`transactions`) | ready |
| CSV | `GET /api/finance/export`, `POST /api/finance/contacts/import` | ready |

---

## 8. CI status

`.github/workflows/ci.yml` runs on every push and pull request to `main`:

1. `npm ci` (uses `actions/checkout@v7` — v7.0.1 — and `actions/setup-node@v7` — v7.2.0, the latest stable releases)
2. Confirm the test database is empty and is named `broker_finance_test`
3. `npm test` — all application tests plus the real-PostgreSQL concurrency suite
4. Verify all six migrations were applied
5. `npm run typecheck`
6. `npm run build`

The job starts an ephemeral **`postgres:17`** service container (PostgreSQL
**17.12** in the run below). It is published only to `127.0.0.1` on the runner,
uses throwaway CI credentials, and is destroyed with the runner. There is no
persistent database and no production credential.

`TEST_DATABASE_URL` is set to
`postgresql://postgres:***@127.0.0.1:5432/broker_finance_test`. The destructive
test guard is unchanged: the suite drops `public`, `app` and `auth`, so it only
runs when the database name contains `test`.

Results:

| Run | Commit | Result |
| --- | --- | --- |
| [48196355573](https://github.com/jaypthakar-cloud/transport-broker-finance/actions/runs/48196355573) | `cf810db` | success — checkout v7.0.1, setup-node v7.2.0, PostgreSQL 17.12, **124 passed (124), 0 skipped**, 6 migrations applied, no deprecation warning |
| [48197062958](https://github.com/jaypthakar-cloud/transport-broker-finance/actions/runs/48197062958) | temp PR #2 | **failure by design** — a wrong assertion failed the concurrency step and the merge stayed blocked |
| [48193821030](https://github.com/jaypthakar-cloud/transport-broker-finance/actions/runs/48193821030) | `b4966a3` | success — PostgreSQL 17.12, 0 tables before migrations, **124 passed (124), 0 skipped**, 13 files, 6 migrations applied |
| [48194508557](https://github.com/jaypthakar-cloud/transport-broker-finance/actions/runs/48194508557) | `3cfe617` | **failure by design** — a temporary wrong assertion made the concurrency step exit 1, so the job stopped before typecheck and build |

The failing run was a deliberate check that the workflow catches a concurrency
failure. It was reverted immediately; the assertion was never a product change.

**Branch protection on `main` is enabled.** The repository was made public to
make this available on a free account (approved by the owner). Configuration:

- Pull request required before merging. Required approvals: 0, so one person
  can work, but a direct push to `main` is refused.
- Required status check: `test, typecheck, build`. The branch must be up to date
  with `main` first.
- The rules apply to administrators too.
- Force pushes and branch deletion are disabled.

Verified with a throwaway pull request #2 from `ci-check/blocked-merge`: CI
failed, GitHub reported the PR as `BLOCKED`, and `gh pr merge` refused with
"the base branch policy prohibits the merge". The PR was closed and the branch
deleted. No broken commit remains on `main` or on this branch.

---

## 9. Remaining production risks

1. Google login is untested. A live Supabase project and Google credentials are
   required.
2. Concurrency is now proven on PostgreSQL 17.6 locally. The production
   database (Supabase) must still run the same file once before go-live, because
   connection pooling and server settings differ.
3. Rate limiting does not work across instances. Choose a single instance, a
   Redis/Postgres counter, or an edge rate limit.
4. No branch protection on `main`; a failing CI run does not block a merge.
5. No Supabase project, backups or point-in-time recovery yet.
6. No email verification or account recovery policy configured.
7. Milestone percentages can differ from amounts after a freight change
   (documented; does not affect balances).
8. An organisation that has any shipment cannot be deleted. This is the
   existing shipment guard, not the milestone trigger: financial history is
   append-only. Offboarding needs an archive/export policy before deletion.

---

## 10. Next steps before deployment

1. Review and merge PR #1.
2. Create a Supabase project; run migrations `0001` to `0006` in order.
3. Configure Google OAuth in Supabase and Google Cloud; set
   `AUTH_PROVIDER=supabase`, `NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL`.
4. Test Google sign-in with two different accounts; confirm each sees only its
   own organisation.
5. Run the concurrency suite against a disposable database on the chosen host
   (it passed locally on PostgreSQL 17.6).
6. Choose and configure the production rate-limit location.
7. Enable branch protection on `main` after the PR is merged.
8. Enable backups/PITR and take one test restore.
