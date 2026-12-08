# Transport Broker Finance — Backend

The money side of the product: what a dealer owes the broker, what the broker
owes a truck owner, and every rupee that moved between them.

This module lives inside the existing Next.js + PostgreSQL repository. It reuses
the project's database layer (`lib/db/connection.ts`), authentication
(`lib/auth/*`), audit table and Row Level Security approach. The fuel/GPS
features that were already in the repository are untouched.

**Status: backend foundation, tested. No finance screens are built yet.**

---

## 1. One-minute overview

```
Broker (organisation)
  ├── Contacts (dealer / truck owner / both)
  │     └── Trucks (one owner may have many trucks)
  ├── Shipments (one dealer, one truck owner, one truck)
  │     ├── Agreed dealer freight      independent amount
  │     ├── Agreed truck-owner freight independent amount
  │     ├── Milestones (initial + remaining, per side, configurable)
  │     └── Transactions (money in from dealer, money out to owner)
  └── Audit log
```

Every figure is calculated, never stored as a running balance:

```
dealer outstanding        = agreed dealer freight      − valid money received
truck-owner outstanding   = agreed truck-owner freight − valid money paid
broker gross difference   = agreed dealer freight      − agreed truck-owner freight
```

"Valid" means the transaction is a `payment` or `adjustment` **and** no reversal
points at it. Reversed entries stay in the ledger for ever and stop counting.

---

## 2. Money rules

| Rule | How it is enforced |
| --- | --- |
| Money is precise | `bigint` paise in the database and in the API. No floats. `lib/finance/money.ts` parses rupee text by string. |
| Percentages are independent | `dealer_*_percent` and `truck_owner_*_percent` are separate columns. Each pair must add to 100. |
| No accidental overpayment | A database trigger locks the shipment row and rejects a payment above the agreed amount. An `adjustment` can exceed it only with a note. |
| No duplicate payments | `transactions.idempotency_key` is unique per broker. A repeat returns the first payment. |
| History cannot be erased | Triggers reject UPDATE and DELETE on `transactions`. Corrections are a `reversal` row plus a new payment. |
| Related writes succeed together | All service work runs inside one database transaction (`withUserContext`), and the trigger holds a row lock on the shipment. |

Rounding: milestone amounts and percentage splits round half up. The "remaining"
amount is always `total − initial`, so the two always add back exactly.

---

## 3. Database

Migrations: `supabase/migrations/0003_finance.sql` (tables, policies, balances),
`0004_shipment_guard.sql` (agreed freight cannot fall below money already moved;
dealer, truck owner and truck cannot change after the first payment) and
`0005_finance_production.sql` (milestones follow a freight change, shipments
cannot be deleted, a payment can still be reversed after cancellation).

### `brokers`
One row per business account. `brokers.id = organizations.id`, so organisation
membership and the existing RLS helpers cover the whole finance module.
Business name stays on `organizations`; this row adds owner name, business
phone, email and preferred language (`en`, `hi` or `gu`).

### `contacts`
`broker_id`, `name`, `phone`, `phone_normalized`, `company_name`, `address`,
`roles contact_role[]`, notes, timestamps.

- `roles` is an array (`dealer`, `truck_owner`). A person who is both is one row.
  Creating a truck or shipment adds the missing role automatically.
- `phone_normalized` is the last 10 digits, set by a trigger, and is the import
  duplicate key.
- Indexes support search by name, company (case-insensitive prefix/contains) and
  phone digits. `GIN(roles)` filters by role.
- `unique (id, broker_id)` lets child tables use composite foreign keys, which
  makes a cross-broker contact reference impossible in the database.

### `trucks`
`broker_id`, `owner_contact_id`, `registration_number`,
`registration_normalized`, `vehicle_type`, notes.

- `unique (broker_id, registration_normalized)` — "GJ 01 AB 1234" and
  "gj-01-ab-1234" are the same truck.
- Composite FK `(owner_contact_id, broker_id)` → `contacts(id, broker_id)`.

### `shipments`
Dealer, truck owner and truck references (all broker-scoped), a reference number
(`SHP-YYMMDD-XXXXXX` when the user does not supply one), goods, loading and
delivery locations, both agreed freights, both percentage pairs, status
(`draft`, `in_transit`, `delivered`, `completed`, `cancelled`), shipment date,
delivery date, notes, timestamps.

A BEFORE trigger checks that the truck belongs to the named truck owner. After
any payment exists, the trigger also refuses to change the dealer, truck owner or
truck, and refuses to reduce agreed freight below the valid money already
received or paid. An increase, or a reduction that stays above money moved, is
allowed. `PATCH /api/finance/shipments/:id` is the only update path; percentages
are not editable after creation.

A freight change re-distributes the payment milestones on that side: completed
milestones keep their amount, cancelled ones are ignored, and the open ones add
up exactly to the new freight. If no milestone is open, the change is refused
because the schedule could not stay consistent. A completed milestone amount
cannot be edited.

Shipments cannot be deleted, by the API or by direct SQL. Cancel a shipment
(`status = 'cancelled'`): it stays for audit and disappears from outstanding
lists. New payments are refused after cancellation, but a wrong payment can
still be reversed.

### `payment_milestones`
`shipment_id`, `side` (`dealer_receivable` / `truck_owner_payable`), `sequence`,
`name` (free text), `amount_paise`, `percentage`, `status` (`pending`, `due`,
`completed`, `cancelled`), `due_date`, `completed_at`, notes.

Four rows are created automatically per shipment (initial + remaining per side).
**No delivery or return condition is hardcoded.** The event that triggers the
final payment is still open; rename or re-date the milestone when the business
decides. A milestone is documentation — balances always come from transactions.
Completion is manual, not automatic. When agreed freight changes, open milestone
amounts are recalculated; completed amounts are frozen.

### `transactions` (append-only ledger)
`broker_id`, `shipment_id`, `contact_id`, `direction` (`money_in` /
`money_out`), `kind` (`payment`, `adjustment`, `reversal`), `amount_paise`,
`payment_date`, method, reference, notes, `idempotency_key`,
`reverses_transaction_id`, `created_by`, `created_at`.

- `money_in` must name the shipment's dealer; `money_out` must name its truck
  owner. A mismatched contact is rejected by the trigger.
- `unique (broker_id, idempotency_key)`.
- `unique (reverses_transaction_id)` — one reversal per transaction.
- No update or delete policy for `authenticated`, plus a trigger that raises on
  UPDATE/DELETE for every role.

### `audit_logs` (existing table, reused)
Shipment creation, status changes, payment recording, reversal, milestone
changes, contact and truck changes, imports. `actor`, `action`, `entity`,
`entity_id`, JSON detail and timestamp.

### Balance function
`app.shipment_balance(shipment_id)` returns the agreed amounts, valid received /
paid totals, both outstanding amounts and the initial/remaining split. Every
service reads balances from this one definition. It runs as the caller, so RLS
still filters.

---

## 4. Multi-broker isolation

Every finance table carries `broker_id`. RLS policies use the existing helpers:

```sql
select / insert / update: app.is_org_member(broker_id) / app.can_write(broker_id)
```

`withUserContext(userId, fn)` starts a transaction, sets `app.user_id` and
switches to the `authenticated` role. The broker is taken from the session, not
from the request body. A viewer (read-only role) can read and cannot write.
The transaction table additionally has no UPDATE or DELETE policy at all.

Tested: broker B cannot read A's contacts, trucks, shipments or payments; a
direct request for A's shipment from B's context returns "not found"; a raw
cross-tenant query through the authenticated role returns zero rows.

---

## 5. Services (`lib/finance/`)

| File | Responsibility |
| --- | --- |
| `money.ts` | rupee ↔ paise parsing, formatting, percentage split (BigInt) |
| `brokers.ts` | register / read the business profile, `audit()` helper |
| `contacts.ts` | create, update, search, `ensureContactRole` |
| `trucks.ts` | create, update, search, duplicate handling |
| `shipments.ts` | create (both sides + percentages), detail, list, update, status, milestones |
| `payments.ts` | record received / paid, idempotency, reversal, history |
| `reports.ts` | outstanding receive/pay, contact account, dashboard |
| `csv.ts` | CSV export and validated contact import |
| `api.ts` | session guard and error → HTTP status mapping |
| `schemas.ts` | Zod input validation (amounts are integer paise) |
| `types.ts`, `map.ts` | API types and row mapping |

Amounts in the TypeScript API are **integer paise**, fields end in `Paise`.
A frontend converts with `rupeesToPaise` / `formatPaise` from `money.ts`.

---

## 6. HTTP API

Authentication: **every** route requires the existing signed session cookie
(`ffi_session`). There is no API token and no JSON login endpoint; the user
signs in through the app's `/login` page. The broker is read from the session,
never from the body. A request without a session returns `401`.

Mutations require `Content-Type: application/json` on the body, except the CSV
export (a GET). State-changing requests are checked for same origin: a browser
`Origin` / `Sec-Fetch-Site` that does not match the site gets `403`. Requests
without those headers (curl, server-to-server) are allowed and still need the
session cookie. Finance mutations are rate limited per user in one server
process: 60 writes/min, 20 payments/min, 10 reversals/min, 5 CSV imports/min.

Common error responses (all endpoints):

| Status | Body | Meaning |
| --- | --- | --- |
| 400 | `{ "error": "…" }` | a business rule failed (overpayment, freight below paid, nothing to update) |
| 403 | `{ "error": "Your role is read-only…" }` | viewer role attempted a write |
| 403 | `{ "error": "Cross-site request blocked." }` | origin check failed |
| 413 | `{ "error": "The request body is too large." }` | JSON body over 2 MB |
| 429 | `{ "error": "Too many attempts…", "retryAfterSeconds": n }` | rate limit; also sends `Retry-After` |
| 400 | `{ "error": "Some values are not valid.", "details": [{ "path", "message" }] }` | Zod validation failed |
| 401 | `{ "error": "Sign in first." }` | no valid session |
| 403 | `{ "error": "Your role does not allow this change." }` | read-only role |
| 404 | `{ "error": "Shipment not found." }` | record does not exist **for this broker** |
| 409 | `{ "error": "This record already exists." }` | rare unique-key conflict (not used for payments) |
| 500 | `{ "error": "Something went wrong. The change was not saved." }` | unexpected server error |

| Method | Path | Required body / query | Purpose |
| --- | --- | --- | --- |
| GET | `/api/finance/broker` | — | business profile; `400` if setup not finished |
| PUT | `/api/finance/broker` | `ownerName`, `phone`; optional `email`, `preferredLanguage` (`en\|hi\|gu`) | create / update profile after signup |
| GET | `/api/finance/contacts` | query `q`, `role`, `limit`, `offset` (all optional) | paginated `{ items, total, limit, offset, hasMore }` |
| POST | `/api/finance/contacts` | `name`, `phone`, `roles` (non-empty array); optional `companyName`, `address`, `notes` | create contact |
| GET | `/api/finance/contacts/:id` | — | one contact with `shipmentCount` |
| PATCH | `/api/finance/contacts/:id` | any subset of contact fields | update contact |
| GET | `/api/finance/contacts/:id/account` | — | shipments on both sides, totals, payment history |
| POST | `/api/finance/contacts/import` | `csv` (string); optional `dryRun` (default `true`) | validated CSV import |
| GET | `/api/finance/trucks` | query `q`, `ownerContactId`, `limit` | search trucks |
| POST | `/api/finance/trucks` | `registrationNumber`, `ownerContactId`; optional `vehicleType`, `notes` | register truck |
| GET | `/api/finance/trucks/:id` | — | one truck |
| PATCH | `/api/finance/trucks/:id` | any subset of truck fields | update truck |
| GET | `/api/finance/shipments` | query `status`, `contactId`, `q`, `limit`, `offset` | paginated list with balances |
| POST | `/api/finance/shipments` | `dealerContactId`, `truckOwnerContactId`, `truckId`, `dealerFreightPaise`, `truckOwnerFreightPaise`; optional percentages, locations, dates, notes | create shipment (milestones follow) |
| GET | `/api/finance/shipments/:id` | — | detail + milestones + payments |
| PATCH | `/api/finance/shipments/:id` | any of `status`, `goodsDescription`, `loadingLocation`, `deliveryLocation`, `deliveryDate`, `notes`, `dealerFreightPaise`, `truckOwnerFreightPaise` | update shipment; freight cannot fall below money moved |
| PATCH | `/api/finance/milestones/:id` | any of `name`, `status`, `dueDate`, `amountPaise`, `notes` | configure a milestone |
| GET | `/api/finance/payments` | query `shipmentId`, `contactId`, `direction`, `limit`, `offset` | paginated history |
| POST | `/api/finance/payments` | `shipmentId`, `direction`, `amountPaise`, `Idempotency-Key` header (or body `idempotencyKey`) | record money in or out |
| POST | `/api/finance/payments/:id/reverse` | `reason` | reverse with a reason |
| GET | `/api/finance/outstanding` | query `side=receive\|pay`, `contactId`, `minAmountPaise`, `sort`, `limit` | pending money, one row per shipment |
| GET | `/api/finance/dashboard` | — | summary counters and totals |
| GET | `/api/finance/export` | query `type=outstanding_receive\|outstanding_pay\|transactions`, optional `contactId` | CSV download |

Full request/response examples, field-by-field, are in
[`docs/FRONTEND_HANDOFF.md`](FRONTEND_HANDOFF.md).

### Create a shipment

```json
POST /api/finance/shipments
{
  "dealerContactId": "…",
  "truckOwnerContactId": "…",
  "truckId": "…",
  "goodsDescription": "Cotton bales",
  "loadingLocation": "Rajkot",
  "deliveryLocation": "Surat",
  "dealerFreightPaise": 10000000,
  "truckOwnerFreightPaise": 8000000,
  "dealerInitialPercent": 90,
  "truckOwnerInitialPercent": 90
}
```

`dealerRemainingPercent` / `truckOwnerRemainingPercent` default to
`100 − initial`. If no percentages are sent, both sides default to 90 / 10
(the example from the business brief) — change this default in
`resolvePercentPair` if the business says otherwise.

### Record a payment

```http
POST /api/finance/payments
Idempotency-Key: 9f1c2c2e-…      ← required
```
```json
{
  "shipmentId": "…",
  "direction": "money_in",
  "amountPaise": 9000000,
  "paymentDate": "2026-12-08",
  "paymentMethod": "bank_transfer",
  "referenceNumber": "UTR12345"
}
```

`money_in` = received from the dealer. `money_out` = paid to the truck owner.
A repeat with the same key returns `{ transaction, duplicate: true }` and does
not create a second row.

### Outstanding lists

`side=receive` returns shipments with dealer outstanding > 0.
`side=pay` returns shipments with truck-owner outstanding > 0.

Filters: `contactId`, `minAmountPaise`. Sort: `oldest` (shipment date, default),
`newest`, `amount_desc`, `amount_asc`. Each row includes the contact, agreed
amount, settled amount, outstanding, last payment date and days outstanding.

---

## 7. CSV import and export

**Export** (implemented): outstanding receive/pay and transaction history, UTF-8
with BOM so Excel opens Gujarati and Hindi names correctly. Amount columns are
integer paise.

**Contact import** (implemented, validated):

```csv
name,phone,company,address,roles
Shah Traders,9876500001,Shah Traders Pvt Ltd,"Rajkot, Gujarat",dealer
Mahesh Transport,9876500002,,,truck_owner
Kiran Bhai,9876500003,,,both
```

- `dryRun` defaults to `true`; nothing is written until the caller sends `false`.
- Each row is reported as `created`, `duplicate` or `invalid` with a reason.
- A phone number already in the business, or repeated in the file, is a
  duplicate. Phone matching uses the last 10 digits.
- `roles` accepts `dealer`, `truck_owner`, `both`, or `dealer|truck_owner`.

**Not implemented:** importing historical shipments and payments from Excel.
This is deliberate. Imported financial rows need an approval step, a source
reference and a reversal path; importing them silently would corrupt balances.
The planned shape is described in §11.

---

## 8. How to run

```bash
npm install
npm run seed          # optional demo fleet (existing feature)
npm run dev           # http://127.0.0.1:3000

npm test              # all tests
npm run typecheck
npm run build
```

The database is the embedded Postgres (PGlite) in `.data/pglite` when
`DATABASE_URL` is empty; migration `0003_finance.sql` applies automatically on
first use. To use Supabase, set `DATABASE_URL` from *Project Settings → Database
→ Connection string* and apply the migrations (`supabase db push` or the SQL
editor). No Supabase project has been created or connected by this work.

Environment variables are unchanged; see `.env.example`. No finance secret is
needed, and no service-role key is used or exposed.

### Bootstrap order for a new business

1. Existing signup (`/register`) creates the user, organisation and owner
   membership.
2. `PUT /api/finance/broker` creates the broker profile row.
3. Create contacts, trucks, then shipments.

---

## 9. Tests and results

`npm test` — **57 finance tests pass**, and **3 real-PostgreSQL concurrency
tests are skipped** because no PostgreSQL server or Docker was available. They
run against an in-memory PostgreSQL with all migrations and RLS policies, through
the real services. Finance tests live in `lib/finance/__tests__/` (`money`,
`finance-flow`, `finance-hardening`, `finance-production`, `api-safety`) and the
skipped real-server suite (`postgres-concurrency`, run with `npm run test:pg` and
`TEST_DATABASE_URL`).

| Scenario | Assertion | Result |
| --- | --- | --- |
| 1. New shipment ₹1,00,000 / ₹80,000 | gross difference ₹20,000; 4 milestones; initial ₹90,000 / ₹72,000 | pass |
| 2. Initial payments ₹90,000 / ₹72,000 | dealer outstanding ₹10,000; owner outstanding ₹8,000 | pass |
| 3. Dealer pays ₹5,000 more | dealer outstanding ₹5,000 | pass |
| 4. Dealer pays final ₹5,000 | dealer outstanding ₹0; owner side untouched | pass |
| 5. Multiple shipments, same contacts | contact account aggregates both; receive and pay never mixed; dashboard totals correct | pass |
| 6. One owner, several trucks | both linked to the owner; duplicate registration rejected | pass |
| 7. Contact with both roles | one row, both roles, usable as dealer and owner | pass |
| 8. Two brokers | no contacts, trucks, shipments or payments visible across tenants; direct access "not found"; raw SQL returns zero rows | pass |
| Overpayment | 1 paisa above agreed is rejected; exact amount is accepted | pass |
| Duplicate submission | same idempotency key returns the first payment, one ledger row | pass |
| Reversal | balance returns to full outstanding; both rows kept; second reversal rejected | pass |
| Immutability | direct UPDATE and DELETE of a transaction raise an error | pass |
| Audit | shipment, payment and reversal actions logged | pass |
| Milestones | rename, re-date and status change work; agreed freight unchanged | pass |
| Money maths | parsing, formatting, 90/10 split, awkward rounding | pass |
| CSV import | dry run writes nothing; invalid and duplicate rows reported; commit creates only valid rows | pass |
| Cross-broker extras | B cannot open A's contact account, reverse A's payment, change A's shipment, or list A's payments | pass |
| Multiple partial payments | four payments across both sides; both outstanding amounts correct | pass |
| Duplicate at the limit | repeating the idempotency key of a payment that reached the agreed amount returns the same transaction, not an error | pass |
| Reversal and replacement | reversed entry stops counting, a replacement payment is accepted, three history rows remain | pass |
| Edit after payment | locations, goods and status change; balance unchanged | pass |
| Freight guard | reduction below money received/paid is rejected; an increase and a safe reduction are accepted | pass |
| Freight after reversal | after reversing the only payment, freight may be reduced | pass |
| Party change guard | dealer, truck owner or truck cannot change after any payment | pass |
| Date format | shipment and payment dates are `YYYY-MM-DD`, never a JS date string | pass |
| Milestone reconciliation | freight ↑ re-distributes open milestones exactly; completed milestones frozen; freight below completed amounts refused | pass |
| Completed milestone guard | amount of a completed milestone cannot be edited | pass |
| No hard delete | direct DELETE of a shipment refused; cancel keeps the record and removes it from outstanding | pass |
| Reversal after cancellation | a wrong payment can still be reversed on a cancelled shipment; new payments are refused | pass |
| Viewer role | owner, manager and viewer permissions; viewer writes rejected by the service and by RLS; viewer reads still work | pass |
| Pagination | contacts, shipments and transactions page with `total` and `hasMore`; silly limits clamped | pass |
| CSRF and rate limit | cross-site origin blocked; same-origin allowed; limit returns 429 with `Retry-After` | pass |
| Bad ids | malformed UUID filters return a validation error, not a database error | pass |
| Request limits | oversized JSON body rejected; non-JSON body rejected; page limits clamped | pass |

Not tested here: a live Supabase project, Vercel deployment, browser requests to
the API, real simultaneous requests. The in-memory test database has one
connection, so two submissions are sent one after the other. The protection is a
row lock on the shipment plus an advisory lock on the idempotency key, designed
for parallel requests, but parallel execution has **not** been run. A real-server
suite exists and is skipped; see `docs/PRODUCTION_SETUP.md` §8.

---

## 10. Known limitations

- No finance UI yet. The API and services are the deliverable.
- Supabase is not connected. Migrations are Supabase-compatible; no project,
  no secrets, no deployment was created.
- Historical Excel import of shipments and payments is not implemented (contacts
  only). Plan in §11.
- The final-payment business trigger is not decided. Milestones are editable
  records with no automatic rule; the system does not mark them complete from a
  transaction.
- Agreed freight can be raised, or lowered only while it stays at or above the
  valid money already received/paid and at or above completed milestone amounts.
  A renegotiation approval step is not confirmed or built.
- Milestone completion is manual. It is not tied to a payment automatically.
- Rate limiting is in memory, per server process. It does not coordinate across
  several instances.
- CSRF defence is `SameSite=Lax` plus an Origin / `Sec-Fetch-Site` check. There
  is no CSRF token for non-browser clients; they must keep the session cookie
  secret.
- There are no down migrations. A bad migration is undone by restoring a backup.
- A cancelled shipment keeps its reference number; cancelled references are not
  reusable.
- Cancelling a shipment only blocks new payments. Existing payments are not
  refunded automatically; use reversals.
- `payment_method` is free text; there is no chart of accounts, GST, TDS, ledger
  posting, invoice or receipt generation.
- Adjustments are allowed above the agreed amount when a note is present. The
  approval workflow for them is not built.
- No file upload; CSV is posted as text in JSON.
- PDF and Excel `.xlsx` export are not implemented; CSV only.
- No rate limiting beyond the unique idempotency key.
- One owner may be linked to a shipment only through a truck they own; the
  database enforces it, so "truck owner changed after loading" needs a new
  shipment or a future transfer workflow.

---

## 11. Plan for Excel import of historical money

Do not insert old rows directly into `transactions`; they would look like
payments made today and would be hard to audit. The plan:

1. Upload and parse the sheet into a staging table
   `import_batches` / `import_rows` with the raw cells and a row hash.
2. Match dealer and truck owner by normalised phone, then by name + company;
   show unmatched and ambiguous rows to the user.
3. Validate every row: positive paise amounts, valid shipment link, payment date
   not in the future, no row beyond the agreed amount, duplicate row hash
   ignored.
4. Show a preview with totals per contact and per side.
5. On approval, insert transactions in one database transaction with
   `kind='payment'`, `idempotency_key = 'import:<batch>:<row>'` and an
   `audit_logs` entry that names the batch. Reject the whole batch on any error.
6. Keep the original file and row results for ever; corrections are reversals.

---

## 12. Notes for the frontend developer

1. **Start at the dashboard**: `GET /api/finance/dashboard` gives both
   outstanding totals, counts and recent shipments in one call. Show *money to
   receive* and *money to pay* as two separate, clearly labelled cards. Never
   net them.
2. **Shipment form**: pick dealer → pick truck owner → pick their truck (filter
   `GET /api/finance/trucks?ownerContactId=`). Only two amount fields are
   essential; keep percentages as advanced settings with a 90 / 10 default. All
   money in the API is paise — convert at the edge.
3. **Payment screen**: open a shipment, show the two outstanding amounts as
   separate buttons ("Received from dealer", "Paid to truck owner"), ask only for
   the amount and date. Generate one UUID as the `Idempotency-Key` when the form
   opens and reuse it for retries; generate a new one only for a new payment.
4. **Contact screen**: `GET /api/finance/contacts/:id/account` returns all
   shipments on both sides, totals and the payment history. Show receivable and
   payable separately.
5. **Pending lists**: reuse `GET /api/finance/outstanding?side=…` with
   `sort=oldest`; add a "Pay" action that opens the payment screen with the
   shipment prefilled.
6. **Mistakes**: never offer "edit" or "delete" on a payment. Offer "reverse"
   with a required reason, then record the correct payment. Show a reversed row
   struck through with its reason.
7. **Errors**: show `error` from the response body. The messages are written for
   the broker, not for a developer.
8. **Languages**: the broker profile stores `preferredLanguage` (`en`, `hi`,
   `gu`). No translations exist yet.
9. **Not available yet**: automatic milestone completion, statement PDFs,
   notifications, historical Excel import. Do not fake them in the UI.
