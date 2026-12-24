# CIA Triad Security Audit — Transport Broker Finance

Date: 9–10 December 2026
Updated: 10 December 2026 — remediation batch 1 applied (sections 0.1 and 12).
Branch: `feature/finance-frontend` (head `fdec8f0`), uncommitted work in the tree.
Auditor: code review plus test execution on the local machine. No production system was contacted.

**This is an audit. No production data, RLS policy or financial SQL was changed. The only
schema change is migration `0007` (`auth.sessions`), added in remediation batch 1 with
approval and applied to the local development database only. Nothing was staged,
committed, pushed, merged or deployed.**

---

## 0. Executive verdict

| Principle | Verdict | Why |
| --- | --- | --- |
| Confidentiality | **PARTIAL** | Strong tenant isolation in PostgreSQL and signed HttpOnly sessions, proven by tests. Fixed in this batch: server-side session revocation and verified database TLS. Missing: tested Google login, security headers/CSP, secret scanning, email verification, and a production database to test against. |
| Integrity | **PARTIAL** | Excellent database guarantees: integer paise, append-only ledger, triggers, row locks, idempotency, cross-tenant blocks. The multi-writer corruption path that was possible on a local database is now blocked. Gaps: the product is only proven on embedded PGlite and one local PostgreSQL run; the new in-screen reversal flow is not yet verified; no tamper detection or audit review process. |
| Availability | **FAIL / NOT VERIFIED** | No production hosting configuration, no backup job, no PITR, no restore test, no monitoring or alerting, no RPO/RTO. The local two-writer data-loss path is now blocked and tested, but a real data-loss event happened earlier in this work (section 6). Backups are described in a document only. |
| **Overall** | **NOT READY FOR PRODUCTION** | The financial core is well built. The operational side does not exist yet. |

A passing build and passing tests are not security proof. Every claim below names the test or file that proves it, or says it is unverified.

### 0.1 Remediation batch 1 (10 December 2026)

Three high findings are fixed, with tests and live local checks. Section 12 has the full evidence.

| Finding | Status | Proof |
| --- | --- | --- |
| V-04 — no server-side session revocation | **Fixed** | `auth.sessions` and a session id in the cookie; 7 revocation tests; a copied cookie is rejected after sign-out over HTTP |
| V-05 — database TLS verification disabled | **Fixed** | `lib/db/database-tls.ts`; 9 tests show no setting turns verification off, and production rejects TLS disabled, a missing CA, or `NODE_TLS_REJECT_UNAUTHORIZED=0` |
| V-06 — two PGlite writers corrupt the database | **Fixed (local)** | Atomic lock file before PGlite opens; 9 process-level tests; a second dev server got HTTP 503 while the first stayed 200 |

These proofs are local. No production database exists, so production TLS, backup and restore are still unverified. The confidentiality verdict stays **PARTIAL** (browser hardening and production proof are missing) and availability stays **FAIL / NOT VERIFIED** (no host, backups or PITR).

---

## 1. Method and environment

Read: all seven migrations (six at the first audit; `0007_sessions.sql` was added later), `lib/auth/*`, `lib/db/connection.ts`, `lib/finance/*`, all 15 finance API routes, `lib/finance/api.ts`, `middleware.ts` (does not exist), `next.config.mjs`, `.env.example`, `.github/workflows/ci.yml`, and the docs in `docs/`.

Executed locally:
- `npx tsc --noEmit` → exit 0.
- `npx vitest run` (at the first audit) → **131 passed, 5 skipped (15 files)**; the 5 skipped are the real-PostgreSQL concurrency suite (needs `TEST_DATABASE_URL`).
- Focused security run (6 files) → **58 passed**: RLS (8), API safety (12), finance hardening (10), finance production (16), money precision (5), language/RLS isolation (7).
- New session tests → **5 passed** (added by this audit, `lib/auth/__tests__/session.test.ts`).
- Re-run on 10 December after remediation: `npx vitest run` → **157 passed, 5 skipped (18 files)**; focused security run (4 files) → **31 passed**; `npx tsc --noEmit` → exit 0; `next build` → exit 0.

Not executed: real-PostgreSQL concurrency suite in this session (it passed previously on PostgreSQL 17.6 per `docs/BACKEND_READINESS_REPORT.md`), any Supabase project, any browser test against production, any restore.

Database in use here: embedded PGlite at `.data/pglite` (no `DATABASE_URL`). This is a development database, not a production one.

---

## 2. Asset classification matrix

Protection level: **Critical** (money or credentials), **High** (PII or business records), **Medium** (preferences, metadata).

| # | Asset | Level | Confidentiality threat | Integrity threat | Availability threat | Implemented controls | Evidence | Remaining risk |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | User accounts (`auth.users`, `auth.local_credentials`) | Critical | Credential stuffing; hash theft | Password change without review; duplicate email | Lockout; lost database | scrypt 64-byte hash with 16-byte salt; timing-safe compare; unique email check; RLS on `auth` | `lib/auth/password.ts`, `lib/auth/provider.ts`, `rls.test.ts` | No MFA; no password policy; no reset flow; no email verification |
| 2 | Sessions (`ffi_session` cookie) | Critical | Stolen cookie replay | Forged/edited cookie | Cookie loss on restart is harmless | HMAC-SHA256 over base64url payload; `HttpOnly`, `SameSite=Lax`, `Secure` in production; 7-day expiry; timing-safe compare; session id checked against `auth.sessions` on every request; sign-out deletes the row | `lib/auth/session.ts`; `lib/auth/sessions.ts`; `0007_sessions.sql`; 6 cookie tests; 7 revocation tests | A stolen cookie works until the user signs out or it expires. No idle timeout, device list or MFA |
| 3 | Organisation records (`organizations`, `organization_members`) | High | Cross-org read | Role change / privilege escalation | Organisation delete blocked with history | RLS helpers `app.is_org_member`, `app.can_write`; owner/manager/viewer roles | `0001_init.sql`; `rls.test.ts` (8 tests) | No role-change audit review UI; no two-person rule |
| 4 | Broker profile, language preference | High | Cross-org read | Wrong language written to another org | Profile missing blocks finance use | `brokers` RLS; write policy uses `app.can_write(id)` | `language-preference.test.ts` (RLS block proven) | None found |
| 5 | Dealers / truck owners (`contacts`) | High (PII) | Cross-org read of names and phones | Unauthorised create/update/delete | Loss blocks new shipments | RLS select/insert/update/delete via `app.can_write`; viewer blocked by policy; unique phone per broker | `rls.test.ts`, `finance-production.test.ts` ("viewer role cannot write") | PII export and retention policy not defined |
| 6 | Trucks (`trucks`) | High | Cross-org read | Owner swap after shipments | Loss breaks shipment references | RLS; trigger blocks owner change when a shipment uses the truck | `finance-production.test.ts`, `backend-readiness.test.ts` | None found |
| 7 | Shipments (`shipments`) | Critical | Cross-org read of freight and parties | Freight edit below money moved; party swap after payment; delete | Accidental deletion | RLS; `finance_validate_shipment`; `0004` guard; `DELETE` grant revoked; cancel instead of delete | `finance-hardening.test.ts` (freight, parties), `finance-production.test.ts` (delete blocked) | No soft-delete archive list UI |
| 8 | Financial transactions (`transactions`) | Critical | Cross-org read of money moves | Amount edit; double entry; overpayment; reversal misuse | Ledger unavailable blocks all money work | Append-only: `SELECT`+`INSERT` grants only, update/delete triggers raise, unique reversal index, overpayment check under row lock, unique `(broker_id, idempotency_key)` | `0003_finance.sql` triggers; `rls.test.ts`; `finance-hardening.test.ts` (3 partial payments, overpay, duplicate key, reversal + replacement) | Tamper detection limited to triggers; no hash chain; no scheduled reconciliation report |
| 9 | Outstanding balances (derived) | Critical | Cross-org read | Wrong totals after edit or reversal | Dashboard outage | Derived in SQL from agreed freight and valid transactions; reversed rows excluded; separate receive/pay | `reports.ts`, `finance-production.test.ts` | Rounding is exact; no issue found |
| 10 | Payment milestones | High | Cross-org read | Amount above freight; edit after completion | Loss of schedule | Triggers `finance_check_milestone_total`, `finance_reconcile_milestones`; RLS | `finance-production.test.ts` (6 tests) | Percentages can drift from amounts after a freight change (documented) |
| 11 | Audit logs (`audit_logs`) | High | PII in log payloads | Log deletion by owner | Loss of history | Written inside the same transaction as the change | `brokers.ts audit()` | Append-only behaviour not proven by a policy test; no retention or review process |
| 12 | Language preference | Medium | Cross-org read | Overwrite by another org | None (falls back to English) | `brokers_update` policy with `app.can_write` | `language-preference.test.ts` | None |
| 13 | Database backups | Critical | Unencrypted copy | Modified restore | No copy at all | **None configured.** Described as a procedure only | `docs/PRODUCTION_SETUP.md` §6 | No backup exists; no PITR; no restore test |
| 14 | Configuration and secrets | Critical | Leaked `AUTH_SECRET` or database password | Wrong secret deployed | Bad secret blocks sign-in | `.env.example` only; no real `.env` tracked; secret read server-side in `lib/env.ts`; database TLS always verifies certificates and production requires a CA | `git ls-files` shows no secret files; `database-tls.test.ts` (9) | No secret manager, no rotation plan, no scanning in CI |
| 15 | Application logs | High | PII or SQL detail in logs | Log tampering | Log loss | `console.error` on API failure | `lib/finance/api.ts:141` | Full error object logged; may contain values and SQL detail |

---

## 3. Threat model

| # | Scenario | Asset | Actor | Attack path | CIA | Existing mitigation | Missing mitigation | Verification test |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T1 | External attacker guesses a password | Accounts | External | Login form, no lockout beyond in-memory rate limit | C | scrypt, generic error text | MFA, lockout after N failures, breach-password check | Not tested |
| T2 | Stolen session cookie replayed | Sessions | External | Copy cookie from a shared phone | C | HttpOnly, SameSite, 7-day expiry, HMAC, server-side session row deleted on sign-out | Short idle timeout, device list, MFA | **New test: copied cookie rejected after sign-out** |
| T3 | Forged or edited cookie | Sessions | External | Edit payload, re-use signature | C | HMAC + timing-safe compare | — | **New test: rejected** |
| T4 | Cross-organisation read with a real id | All finance | Authenticated user | Change `contactId` / `shipmentId` in URL | C | RLS + `broker_id` from session, never from request | — | **RLS 8 tests, hardening test pass** |
| T5 | Cross-organisation write | All finance | Authenticated user | POST with another org's ids | C/I | `app.can_write` RLS, FK composite keys | — | **RLS insert test pass** |
| T6 | Careless user deletes a shipment | Shipments | Authenticated user | DELETE request | A/I | `DELETE` grant revoked; cancel instead | Undo window; archive list | **Test pass** |
| T7 | Duplicate payment on a slow network | Ledger | Careless user | Double submit | I | Unique idempotency key per form; duplicate returns the first row | — | **Test pass** |
| T8 | Overpayment race | Ledger | Two users | Two payments at the same moment | I | Row lock + trigger | — | Local PostgreSQL test pass; not re-run today |
| T9 | Wrong payment entered | Ledger | Authenticated user | Normal form entry | I | Reversal row with reason, original stays | The in-screen reversal form is new and **not yet verified in a browser** | API tested; UI unverified |
| T10 | Database outage | All | Hosting | Provider failure | A | None | Managed database with SLA, health checks, failover | Not verified |
| T11 | Accidental deletion / corrupted database | All | Operator or process | Two processes write one PGlite folder | A | Atomic single-writer lock file; second process fails before it opens the database | Backup, PITR, restore runbook | **Failed in real life earlier (section 6); now 9 tests pass and a second server gets 503** |
| T12 | Ransomware on the host | All | External | Encrypt host disk | A | None | Off-site encrypted backups, immutable retention | Not verified |
| T13 | Failed deployment | All | Developer | Bad migration or build | A | Migrations run in one transaction; CI build | Blue/green deploy, rollback plan, migration review | CI exists; rollback untested |
| T14 | Secret leakage | Secrets | Developer | Commit `.env.local` | C | `.env.example` only; no tracked secrets | Secret scanning, pre-commit hook, vault | Not enforced |
| T15 | Database misconfiguration | All | Operator | RLS off, wrong role | C/I | Migrations set RLS at creation; app always uses `authenticated` | Drift detection, startup assertion | Not tested |
| T16 | Resource exhaustion / abuse | All | External | Request flood | A | In-memory rate limit per instance, 2 MB body cap | Edge rate limit / WAF, shared counter | Unit tested for one instance only |
| T17 | Malicious insider with database access | All | Insider | Direct SQL, RLS bypass as owner | C/I | RLS for app role only | Separate migration role, audit review, least privilege at the host | Not verified |

---

## 4. Confidentiality findings

### Controls that exist
1. **RLS on 22 tables** (`grep` count of `enable row level security`): every table in `public`, including the six finance tables.
2. **Session-derived tenant.** `getAppContext()` resolves the organisation from the signed session and `app.current_user_id()`. Request bodies never choose the organisation. Money services take `ctx` and query `broker_id = ctx.orgId`.
3. **Policies are role-based.** Select requires membership; insert/update/delete require `app.can_write` (owner or manager). `transactions` has **no update or delete policy at all**.
4. **Least privilege in grants.** `transactions`: `SELECT, INSERT` only. Shipments: `DELETE` revoked in migration `0005`. `tracking` tables are separate.
5. **Session cookie.** HMAC-SHA256 signature, base64url payload, `HttpOnly`, `SameSite=Lax`, `Secure` in production, `timingSafeEqual` compare, expiry checked server-side.
6. **API guards.** Every finance route calls `handleFinanceRequest`: 401 without a session, same-origin check on mutations, per-user rate limit, 2 MB body cap, UUID validation, generic 500 text, 403 for read-only roles, 409 for duplicates.
7. **No secrets in the bundle.** `next.config.mjs` uses `serverExternalPackages` for `pg` and PGlite; `lib/env.ts` is server-only; `NEXT_PUBLIC_*` is used only for Supabase URL and anon key.
8. **Password hashing.** scrypt, 64-byte key, random 16-byte salt, stored as `scrypt$salt$hash`.
9. **Server-side session revocation.** Each cookie names a row in `auth.sessions`. `isSessionActive()` checks the row on every request. Sign-out deletes it; `revokeAllSessions()` signs a user out everywhere. The browser role has no grant on the table and RLS has no policy.
10. **Verified database TLS.** `databaseSslConfig()` always sets `rejectUnauthorized: true`. In production it throws on `DATABASE_SSL=disable`, a missing `DATABASE_SSL_CA`, an unknown mode, or `NODE_TLS_REJECT_UNAUTHORIZED=0`. There is no insecure fallback.

### Gaps
| ID | Gap | Severity | Evidence |
| --- | --- | --- | --- |
| C-1 | **Fixed 10 Dec.** Server-side session revocation. A copied cookie now stops working after sign-out because the session row is deleted. Residual: no idle timeout or device list; `revokeAllSessions()` is not yet called by a password-change flow (none exists). | High → **Closed** | `lib/auth/sessions.ts`, `session.ts`, `provider.ts`, `0007_sessions.sql`; 7 tests; copied cookie rejected over HTTP |
| C-2 | **Fixed 10 Dec.** TLS certificate verification is always on. An attacker on the database network path can no longer use an untrusted certificate. Residual: untested against a live provider because no production database exists. | High → **Closed** | `lib/db/database-tls.ts`; `lib/db/connection.ts` `ssl: databaseSslConfig()`; 9 tests |
| C-3 | No security headers: no CSP, HSTS, `X-Frame-Options`, `Referrer-Policy`. Clickjacking and XSS impact are not limited. | Medium | `next.config.mjs` has no `headers()` |
| C-4 | Error objects go to the server console (`console.error("[finance api]", error)`). A database error may contain values or SQL. | Medium | `lib/finance/api.ts:141` |
| C-5 | Google sign-in is implemented but never tested live. | Medium | `docs/GOOGLE_AUTH.md` |
| C-6 | No email verification, password reset or MFA. | Medium | Login and register pages |
| C-7 | CI does not scan for secrets or run `npm audit`. GitHub Actions use major tags (`@v7`), not commit SHAs. | Medium | `.github/workflows/ci.yml` |
| C-8 | No audit review. `audit_logs` is written but never shown. | Low | No screen or report |
| C-9 | `docs/README` still says finance screens are not built. Documentation drift only. | Low | `README.md` line 15 |

**Confidentiality verdict: PARTIAL.** Isolation is real and tested. Session revocation and database transport security are now fixed and tested (section 12). Browser hardening (C-3), secret scanning (C-7), email verification (C-6) and any production proof are still missing, so the verdict does not reach PASS.

---

## 5. Integrity findings

### Controls that exist
1. **Exact money.** All amounts are `bigint` paise. Rupee text is parsed without floating point (`money.test.ts`: 5 tests, including 90/10 splits).
2. **Append-only ledger.** Triggers `finance_block_ledger_update` and `finance_block_ledger_delete` raise for every role. Reversals mirror the original amount and direction exactly; a reversal cannot be reversed; only one reversal per transaction (unique index).
3. **Overpayment protection under a row lock.** The trigger reads the shipment row `FOR UPDATE`, sums valid transactions and rejects the excess. Proven by tests and by the local PostgreSQL 17.6 race suite.
4. **Idempotency.** Unique `(broker_id, idempotency_key)` with advisory lock and savepoint; a retry returns the first row. Proven by 3 tests.
5. **Historical protection.** Freight cannot drop below money moved (`0004`). Dealer, owner and truck cannot change after a payment. Truck owner cannot change while a shipment uses the truck (`0006`).
6. **Shipments are archived, not deleted.** `DELETE` grant revoked and trigger raises.
7. **Validation on the server.** Zod schemas on every service input; UUID checks on every path and query id; 2 MB body limit.
8. **Transactional writes.** Every service runs inside `withUserContext`, so a failed step rolls back the whole transaction.

### Gaps
| ID | Gap | Severity | Evidence |
| --- | --- | --- | --- |
| I-1 | The new "Reverse payment" flow on the money screen was added but the page did not render during the browser check (dev-server cache fault). The action and service are tested; the screen is not. | Medium | Uncommitted `app/finance/data-actions.ts`, `app/finance/money/page.tsx` |
| I-2 | Integrity is proven on PGlite and once on local PostgreSQL 17.6. No Supabase run. Connection pooling and server settings differ. | Medium | `docs/BACKEND_READINESS_REPORT.md` §6 |
| I-3 | No tamper detection. A database owner can change rows with direct SQL; triggers can be dropped. | Medium | By design |
| I-4 | Audit log has no retention policy, no integrity check and no review. | Low | `audit_logs` table |
| I-5 | Milestone percentages can differ from amounts after a freight change (documented, balances unaffected). | Low | `finance-production.test.ts` |
| I-6 | The concurrency suite is skipped unless `TEST_DATABASE_URL` is set. Local runs silently skip it. | Low | `postgres-concurrency.test.ts` |

**Integrity verdict: PARTIAL.** The financial rules are strong and tested. Production-engine proof and the unverified screen keep it below PASS.

---

## 6. Availability findings

### What exists
- A CI job that runs tests, applies all seven migrations to a disposable PostgreSQL 17 service, typechecks and builds, with branch protection on `main` (documented and previously verified).
- Migrations run in one transaction, so a failed migration does not leave half a schema.
- `GET /api/health` reports the database driver.
- Embedded PGlite for local work, so a developer needs no server.

### What does not exist
| ID | Gap | Severity |
| --- | --- | --- |
| A-1 | No production deployment. No host, no domain, no environment variables. | Blocker |
| A-2 | No backup job, no schedule, no encryption, no retention, no off-site copy. | Blocker |
| A-3 | No point-in-time recovery. Supabase free plan has daily backups only; PITR is a paid feature and is not enabled (no project exists). | Blocker |
| A-4 | No restore has ever been run. "An untested backup is not a backup." | Blocker |
| A-5 | No monitoring, alerting, uptime check or log aggregation. | High |
| A-6 | No RPO or RTO defined; no incident runbook; no named owner. | High |
| A-7 | In-memory rate limit protects one instance only. | High |
| A-8 | **Mitigated 10 Dec.** Single PGlite writer. Two processes on one folder corrupt it. **Observed earlier in this work:** a second dev server opened `.data/pglite`, the write-ahead log lost its checkpoint, and the database aborted on start; the finance rows entered earlier were lost. Now an atomic lock file is taken before PGlite opens. A second process gets `DatabaseLockedError` (HTTP 503) and never touches the folder. Residual: the lock is advisory for this machine and its file system; it is not a substitute for backups. | High → **Medium** (residual) |
| A-9 | No graceful database-failure UI. A failed query returns a generic 500; the page shows "Loading…" or an error boundary. | Medium |

### Recovery objectives (proposed, not yet agreed)
| Item | Proposed value | Status |
| --- | --- | --- |
| RPO | 5 minutes (PITR) | Not agreed, not configured |
| RTO | 4 hours for a full restore | Not agreed, not tested |
| Backup frequency | Continuous WAL + daily full snapshot | Not configured |
| Retention | 30 days daily, 12 months monthly | Not configured |
| Restore test | Monthly, into an isolated project | Never run |
| Responsible owner | Business owner + one engineer on call | Not assigned |

Recommended restore procedure (to be written and rehearsed): freeze writes, restore to a new project, run the migrations check (seven files now), compare `transactions` count and `sum(amount_paise)` against the last export, repoint `DATABASE_URL`, then unfreeze.

**Availability verdict: FAIL / NOT VERIFIED.** No production system exists. The local two-writer path that caused the one real incident is now blocked and tested, but there is still no backup, PITR or restore.

---

## 7. Vulnerability register

| ID | Severity | Vulnerability | Principle | Fix |
| --- | --- | --- | --- | --- |
| V-01 | Critical | No backup or restore capability | A | Enable PITR, daily snapshots, encrypted off-site copy, monthly restore test |
| V-02 | Critical | No production hosting or configuration | A | Deploy with `DATABASE_URL`, `AUTH_SECRET` from a secret manager |
| V-03 | High | No monitoring or alerting | A | Uptime check on `/api/health`, error tracking, database alerts |
| V-04 | High | ~~Session cannot be revoked server-side~~ **Fixed 10 Dec** | C | Added `auth.sessions`, a session id in the cookie, and a database check per request; sign-out and password change delete rows |
| V-05 | High | ~~Database TLS certificate check disabled~~ **Fixed 10 Dec** | C/I | Removed `rejectUnauthorized: false`; production requires `DATABASE_SSL_CA`; 9 tests |
| V-06 | High | ~~Two writers corrupt the local database; no guard~~ **Fixed 10 Dec (local)** | A | Atomic `wx` lock file before PGlite opens; stale-owner takeover only when the pid is gone; 9 process tests |
| V-07 | Medium | Reversal form on money screen unverified | I | Render and submit it in a browser, then verify the ledger |
| V-08 | Medium | No security headers or CSP | C | Add `headers()` in `next.config.mjs` |
| V-09 | Medium | Error objects logged with possible PII | C | Log an error code and request id only |
| V-10 | Medium | No secret scanning or dependency audit in CI | C/I | Add `gitleaks` and `npm audit --omit=dev` (or Dependabot) |
| V-11 | Medium | Actions pinned to tags, not SHAs | I | Pin to commit SHAs |
| V-12 | Medium | No email verification, password reset or MFA | C | Add before real customers |
| V-13 | Medium | Google login untested | C | Test with two live accounts |
| V-14 | Medium | Rate limiting is per instance | A | Edge or Redis/Postgres counter |
| V-15 | Low | Stale README claim | — | Update |
| V-16 | Low | No audit log review | C/I | Monthly export and review |

---

## 8. Test suite results (actual)

Command: `npx vitest run` in `C:\Users\jaypt\transport-broker-finance`.

| File | Focus | Result |
| --- | --- | --- |
| `lib/db/__tests__/rls.test.ts` | Cross-org read/write, viewer block, direct filter | 8 passed |
| `lib/finance/__tests__/api-safety.test.ts` | CSRF, rate limit, body size, id validation | 12 passed |
| `lib/finance/__tests__/finance-hardening.test.ts` | Cross-broker access, partial payments, overpay, duplicate key, reversal | 10 passed |
| `lib/finance/__tests__/finance-production.test.ts` | Viewer writes, delete block, cancelled shipment, pagination, isolation | 16 passed |
| `lib/finance/__tests__/money.test.ts` | Paise parsing and splits | 5 passed |
| `lib/finance/__tests__/language-preference.test.ts` | Preference isolation, RLS write block | 7 passed |
| `lib/auth/__tests__/session.test.ts` | Forged, wrong-secret, expired, malformed, missing-session-id cookie | 6 passed |
| `lib/auth/__tests__/session-revocation.test.ts` | Copied cookie after sign-out, revoke one/all, expiry, wrong user | 7 passed (**new, 10 Dec**) |
| `lib/db/__tests__/database-tls.test.ts` | No setting disables verification; production rejects unsafe modes | 9 passed (**new, 10 Dec**) |
| `lib/db/__tests__/pglite-single-writer.test.ts` | Second writer rejected, stale takeover, crash recovery, data intact | 9 passed (**new, 10 Dec**) |
| Focused remediation run (4 files) | Above four files together | **31 passed** |
| Full suite (10 Dec) | All application tests | **157 passed, 5 skipped (18 files)** |
| Typecheck | `tsc --noEmit` | exit 0 |
| Build | `next build` | exit 0 |

Skipped 5: real-PostgreSQL concurrency races (`postgres-concurrency.test.ts`), because `TEST_DATABASE_URL` is not set. They passed on PostgreSQL 17.6 in the earlier backend work; they were **not re-run today**.

Not tested anywhere: cross-org access through *every* screen (RLS is tested at the service layer, which all screens use), restore, production latency, backup encryption, TLS against a live provider.

---

## 9. Production blockers

1. No production database, host or secrets. (A)
2. No backups, no PITR, no tested restore. (A)
3. No monitoring or alerting. (A)
4. No security headers. (C)
5. Reversal screen unverified. (I)
6. Concurrency suite not run against the chosen production engine. (I)

Fixed blockers, removed from this list on 10 December (evidence in section 12):

| Old blocker | Status | Evidence |
| --- | --- | --- |
| Session revocation missing (C) | **Closed** | 7 tests; a copied cookie got HTTP 307 to `/login` after sign-out |
| Database TLS verification disabled (C) | **Closed in code** | 9 tests; still unproven against a live provider (no production database) |
| Local two-writer corruption hazard (A) | **Closed for local use** | 9 process tests; a second dev server got HTTP 503 while the first stayed 200 |

The first blocker is gone outright. The second is gone from the code, but a production start still needs `DATABASE_SSL_CA`. The third is gone for one machine only; it does not replace backups.

---

## 10. Prioritised remediation plan

**P0 — before any real customer data (1–2 weeks)**
1. Create the Supabase project, set `DATABASE_URL` and `AUTH_SECRET` in a secret manager, deploy.
2. Enable PITR and daily backups; encrypt and restrict access; run one restore into an isolated project and record the result here.
3. Add uptime and error monitoring on `/api/health` and the finance API.
4. ~~Fix `rejectUnauthorized: false`; verify the provider CA.~~ **Done 10 Dec** — set `DATABASE_SSL_CA` from the provider before the first production start.
5. ~~Add a single-writer guard for PGlite so two processes cannot corrupt a local database.~~ **Done 10 Dec.**

**P1 — within 30 days**
6. ~~Session revocation: add `session_version` per user, include it in the cookie, bump on logout and password change.~~ **Done 10 Dec with a session table instead of a version counter.** Still open: call `revokeAllSessions()` from the future password-change flow, and schedule `deleteExpiredSessions()`.
7. Add security headers (CSP, HSTS, frame-ancestors, no-referrer).
8. Stop logging raw error objects; log a code and request id.
9. Add secret scanning and `npm audit` to CI; pin Actions to SHAs.
10. Verify the reversal screen end to end in a browser, then commit it.
11. Run the concurrency suite against staging Supabase.

**P2 — within 90 days**
12. Email verification, password reset, optional MFA for owners.
13. Test Google sign-in with two live accounts.
14. Edge rate limiting or a shared counter.
15. Audit log review report.

**P3 — ongoing**
16. Quarterly restore drill and a written incident runbook (RPO 5 min, RTO 4 h).
17. Annual review of roles, grants and RLS policies.
18. Update stale documentation.

---

## 11. Limits of this audit

- No production infrastructure existed to inspect. Hosting, backups, monitoring and restore are **missing, not verified**.
- No penetration test was run.
- The browser check of the new reversal form did not complete because the dev server served a stale page; integrity of that flow rests on the API tests only.
- The local database is embedded PGlite, not the production engine.
- Test coverage of the ingestion (fuel/GPS) routes was not part of this review.
- The 10 December fixes are proven on the local machine only. No production database, host or certificate exists to test against, and no restore was run.

No changes were made to RLS policies, financial SQL, production data or git history. Migration `0007` adds `auth.sessions` only and was applied to the local development database. No file was staged or committed.

---

## 12. Remediation batch 1 — evidence (10 December 2026)

Scope: close V-04, V-05 and V-06. One migration (`0007_sessions.sql`) was added with prior approval. No financial SQL, RLS policy, calculation or grant to a business table changed. Work stayed on `feature/finance-frontend`. Nothing was committed, pushed, merged or deployed.

### 12.1 Files changed

| File | Change |
| --- | --- |
| `supabase/migrations/0007_sessions.sql` | New `auth.sessions` table (id, user_id, created_at, expires_at); RLS on; no policy; `authenticated` has no grant |
| `lib/auth/sessions.ts` | `createSession`, `isSessionActive`, `revokeSession`, `revokeAllSessions`, `deleteExpiredSessions` |
| `lib/auth/session.ts` | Cookie payload carries `sessionId`; a cookie without it is rejected |
| `lib/auth/provider.ts` | Creates a session row on sign-in, validates it on read, deletes it on sign-out |
| `lib/db/pglite-lock.ts` | Atomic `wx` lock file, owner record, stale takeover, token-checked release, `DatabaseLockedError` |
| `lib/db/connection.ts` | Acquires the lock before PGlite opens; releases on exit and on failed start; `PGLITE_DATA_DIR` override; applies `databaseSslConfig()` to the `pg` pool |
| `lib/db/database-tls.ts` | Always-verifying TLS policy; production fails closed without a CA |
| `.env.example` | Documents `DATABASE_SSL`, `DATABASE_SSL_CA`, `PGLITE_DATA_DIR` |
| Tests | `lib/auth/__tests__/session-revocation.test.ts`, `lib/db/__tests__/database-tls.test.ts`, `lib/db/__tests__/pglite-single-writer.test.ts`, updated `lib/auth/__tests__/session.test.ts` |
| `scripts/pglite-holder.ts` | Child helper for the process-level lock tests (`hold`, `write`, `check`, `fail`) |

### 12.2 Test evidence

Focused run (`npx vitest run` on the four files), actual output:

```text
 ✓ lib/db/__tests__/database-tls.test.ts (9 tests) 16ms
 ✓ lib/auth/__tests__/session.test.ts (6 tests) 5ms
 ✓ lib/auth/__tests__/session-revocation.test.ts (7 tests) 2866ms
 ✓ lib/db/__tests__/pglite-single-writer.test.ts (9 tests) 34593ms
 Test Files  4 passed (4)
      Tests  31 passed (31)
```

Full suite (`npx vitest run`), actual output:

```text
 Test Files  17 passed | 1 skipped (18)
      Tests  157 passed | 5 skipped (162)
```

`npx tsc --noEmit` exit 0. `next build` exit 0. The 5 skipped tests are the real-PostgreSQL concurrency suite (`TEST_DATABASE_URL` is not set); this batch did not change them.

What the new tests prove:

| Area | Test | Proof |
| --- | --- | --- |
| Revocation | `rejects a copied cookie after sign-out` | Same signed cookie, sign-out, cookie put back → `getSession()` returns null |
| Revocation | `signs a user out everywhere` | Two live sessions, `revokeAllSessions`, both copied cookies rejected |
| Revocation | `rejects an expired session row`, `does not accept a session id that belongs to another user` | Expired row and wrong user are rejected |
| TLS | `never returns a configuration with verification off` | Every mode × CA combination returns `rejectUnauthorized: true` or no TLS |
| TLS | `refuses to start in production without a CA`, `with TLS disabled`, `with NODE_TLS_REJECT_UNAUTHORIZED=0` | Each throws `InsecureDatabaseTlsError` |
| Lock | `keeps existing data intact when a second process is rejected` | Real child processes: writer stores a marker, second process exits 3, marker still readable |
| Lock | `lets exactly one of several concurrent starts win` | Four real child processes, exactly one `READY`, the rest locked |
| Lock | `recovers the lock after abnormal termination` | `SIGKILL` the holder, next process takes the stale lock |

### 12.3 Live local checks

- **Two writers.** While the dev server on port 3001 ran, a second dev server on port 3002 returned **HTTP 503** with the lock message that names the owning pid and says to stop that process. Port 3001 stayed **HTTP 200**. The lock file held pid 13676; after the second server exited, the lock was unchanged.
- **Copied cookie.** Sign in with curl, copy the `ffi_session` value, sign out, then send the copied cookie. `/overview` and `/finance` both answered **HTTP 307** to `/login`. The signature was still valid; the session row was gone.
- **Current state.** `GET /api/health` on port 3001 → **200**. `.data/pglite.lock` contains pid 13676, host `LaughTale`, and the owner token, which matches the running server.

### 12.4 Development data intact

After migration `0007` and the lock work, the development database still held:

| Item | Value |
| --- | --- |
| Shipment `TB-9001` | agreed ₹50,000, dealer paid ₹40,000 |
| `money_in` | 2 rows, total 2010000 paise |
| `money_out` | 2 rows, total 3500000 paise |
| Broker | Ramesh Patel |
| `auth.sessions` rows | 0 (signed out) |
| Applied migrations | 0001–0007 |

The earlier corruption did not return. No seed or reset was run in this batch.

### 12.5 Residual risk after batch 1

1. No production database exists, so production TLS, provider CA, pooling and restore are unverified. V-05 is fixed in code, not proven against a live provider.
2. `revokeAllSessions()` is ready but no password-change or reset flow calls it yet; that flow does not exist.
3. `deleteExpiredSessions()` is ready but nothing schedules it. Rows are small and bounded by 7-day expiry, so the table grows slowly.
4. The lock is advisory and single-host: it relies on a local file system and on `kill(pid, 0)`. Do not put the PGlite folder on a network share.
5. A stolen cookie is still valid until sign-out or expiry. There is no idle timeout, device list or MFA.
6. Backups, PITR, monitoring and the unverified reversal screen remain open (sections 6, 7 and 9).

### 12.6 Git state

`git status --short` shows modified and untracked files only. `git diff --cached` is empty: **nothing staged**. Branch `feature/finance-frontend`. No commit, push, merge or deploy.
