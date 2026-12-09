# Frontend Handoff — Transport Broker Finance

This document is for the next developer (human or AI) who builds the user
interface on top of the finance backend. It explains what exists, how it behaves,
and how to call it. It does not ask you to change the backend.

**State of the backend:** implemented and tested on local PostgreSQL. No
Supabase project is connected. No finance page exists yet. No browser request to
these routes has been tested; the routes were checked only for start-up and for
rejecting requests without a session.

---

## 1. Architecture

```
Browser (Next.js App Router, React server components)
   │  fetch() to /api/finance/*  (same origin, session cookie)
   ▼
Next.js route handlers  →  lib/finance services  →  lib/db/connection.ts
                                                     │
                                    local: embedded Postgres (PGlite) .data/pglite
                                    prod:  Supabase / any PostgreSQL (DATABASE_URL)
```

- One app, one deployment. The API is part of the Next.js app.
- The database enforces tenant isolation with Row Level Security. The app does
  not pass a broker id in requests; the session decides the broker.
- Financial rules live in the database (constraints, triggers, one balance
  function). The services wrap them in transactions.

Files:

| Path | What it is |
| --- | --- |
| `supabase/migrations/0001_init.sql` | existing auth/organisation schema and RLS helpers |
| `supabase/migrations/0003_finance.sql` | finance tables, policies, balance function |
| `supabase/migrations/0004_shipment_guard.sql` | freight/party guard after payments |
| `supabase/migrations/0006_backend_readiness.sql` | truck-owner change guard, milestone total guard |
| `lib/finance/*.ts` | services (contacts, trucks, shipments, payments, reports, CSV) |
| `lib/finance/api.ts` | session guard, JSON body reader, error → HTTP mapping |
| `app/api/finance/**` | HTTP endpoints |
| `lib/db/__tests__`, `lib/finance/__tests__` | tests |

---

## 2. Database tables and relationships

```
organizations 1──1 brokers
      │                │
      └──────┬─────────┘ (brokers.id = organizations.id)
             │
         contacts ──── owned trucks (1 owner → many trucks)
             │
         shipments ── dealer_contact_id  → contacts
             │       ── truck_owner_contact_id → contacts
             │       ── truck_id → trucks
             ├── payment_milestones (4 per shipment by default)
             └── transactions (append-only)
```

| Table | Key fields | Notes |
| --- | --- | --- |
| `brokers` | `id` (= organisation id), `owner_name`, `phone`, `email`, `preferred_language` | business name lives on `organizations.name` and is returned as `businessName` |
| `contacts` | `broker_id`, `name`, `phone`, `phone_normalized`, `company_name`, `address`, `roles[]` | one row per person; `roles` is `dealer`, `truck_owner` or both |
| `trucks` | `broker_id`, `owner_contact_id`, `registration_number`, `registration_normalized`, `vehicle_type` | registration unique per broker after normalisation |
| `shipments` | dealer/owner/truck ids, both agreed freights, both percentage pairs, status, dates | percentages per side must total 100 |
| `payment_milestones` | `shipment_id`, `side`, `sequence`, `name`, `amount_paise`, `status`, `due_date` | names and dates are editable; no automatic completion |
| `transactions` | `shipment_id`, `contact_id`, `direction`, `kind`, `amount_paise`, `payment_date`, `idempotency_key`, `reverses_transaction_id` | never updated or deleted |

Money rules:

- All amounts are **integer paise**. `10000000` = ₹1,00,000.
- Dealer receivables and truck-owner payables are separate. Never subtract one
  from the other to show a single "balance".
- `grossDifferencePaise` = dealer freight − truck-owner freight.
- A reversed transaction is excluded from all balances. It remains visible in
  history with `kind: "reversal"` and the original has `isReversed: true`.

---

## 3. Authentication flow

There is no separate API login and no API token.

1. The user signs in through the existing pages: `/register` or `/login`.
   These are server actions that set the signed, HttpOnly cookie `ffi_session`.
2. All `/api/finance/*` routes read that cookie through the existing session
   provider. No `Authorization` header is used.
3. A request without a valid session gets:

```http
HTTP/1.1 401 Unauthorized
Content-Type: application/json

{ "error": "Sign in first." }
```

4. The broker is the user's organisation from `organization_members`. The client
   cannot choose it.
5. Roles: `owner` and `manager` can write. `viewer` can read and gets `403` on
   writes. The check exists in the service **and** in Row Level Security; the UI
   rule is only a convenience.
6. Google sign-in exists through Supabase Auth (`/auth/google` → `/auth/callback`).
   It is shown on the login and register pages only when
   `AUTH_PROVIDER=supabase` and the Supabase keys are set. It is **not tested**
   with live credentials. Setup: [docs/GOOGLE_AUTH.md](GOOGLE_AUTH.md). Email and
   password keep working in both modes.
7. State-changing requests must be same-origin. Browsers that send `Origin` or
   `Sec-Fetch-Site` must match this site, otherwise `403` "Cross-site request
   blocked." Same-origin `fetch` needs no extra header.
8. Send `Content-Type: application/json` on every JSON body. A missing or wrong
   content type is `400`.
9. Finance mutations are rate limited per signed-in user in one server process:
   60 writes/min, 20 payments/min, 10 reversals/min, 5 imports/min. A `429`
   includes `retryAfterSeconds` and a `Retry-After` header.

Browser call pattern (same-origin):

```ts
const response = await fetch("/api/finance/dashboard", {
  credentials: "same-origin", // default for same-origin, kept explicit
  headers: { Accept: "application/json" },
});
if (response.status === 401) {
  window.location.href = "/login";
}
const data = await response.json();
```

If you build a mobile app or a separate domain later, you need a token endpoint
and CSRF protection. Neither exists now. Do not invent a broker id parameter to
replace the session.

**Safety note:** the only CSRF protection today is `SameSite=Lax` on the session
cookie plus same-origin requests. Keep every mutating call same-origin, and do
not add a permissive CORS rule without adding a CSRF token.

---

## 4. Conventions

### Money

API amounts are integer paise. Convert only at the edge:

```ts
import { rupeesToPaise, formatPaise } from "@/lib/finance/money";

const paise = rupeesToPaise("1,00,000.50"); // 10000050, throws on bad input
formatPaise(10000000);                       // "₹1,00,000.00"
formatPaise(800000, { decimals: false });    // "₹8,000"
```

Never use `parseFloat` for money and never store rupees in a float.

### Dates

- Date fields (`shipmentDate`, `paymentDate`, `dueDate`, `deliveryDate`) are
  strings in `YYYY-MM-DD`.
- Timestamps (`createdAt`, `completedAt`) are ISO 8601 UTC strings.
- Send `paymentDate` as `YYYY-MM-DD`; omit it to use today.

### Enumerations

| Field | Values |
| --- | --- |
| `roles` | `dealer`, `truck_owner` |
| shipment `status` | `draft`, `in_transit`, `delivered`, `completed`, `cancelled` |
| direction | `money_in` (received from dealer), `money_out` (paid to truck owner) |
| transaction `kind` | `payment`, `adjustment`, `reversal` |
| milestone `status` | `pending`, `due`, `completed`, `cancelled` |
| milestone `side` | `dealer_receivable`, `truck_owner_payable` |

### Pagination

Contact search, shipment lists and payment history return a page object:

```json
{ "items": [], "total": 0, "limit": 25, "offset": 0, "hasMore": false }
```

Send `limit` and `offset` as query parameters. Use `hasMore` for "Load more", or
show `total` with page numbers. Limits are clamped on the server (contacts 100,
shipments 100, payments 200). Outstanding lists and the dashboard are not
paginated; they return the rows or totals they document.

---

## 5. Endpoints

Every endpoint is under `/api/finance`. Fields not marked optional are required.

### 5.1 Business profile

**GET `/api/finance/broker`** — read profile. `400` if onboarding is not complete.

```json
{
  "id": "aaaaaaaa-1111-4111-8111-111111111111",
  "businessName": "Patel Transport",
  "ownerName": "Ramesh Patel",
  "phone": "9876543210",
  "email": "ramesh@example.com",
  "preferredLanguage": "gu",
  "createdAt": "2026-12-08T22:48:14.304Z"
}
```

**PUT `/api/finance/broker`** — create or update. Required: `ownerName`, `phone`.
Optional: `email`, `preferredLanguage` (`en`, `hi`, `gu`). Returns the profile.
`403` for a viewer. Call this once after signup, before anything else.

```json
{ "ownerName": "Ramesh Patel", "phone": "9876543210", "preferredLanguage": "gu" }
```

---

### 5.2 Contacts

**GET `/api/finance/contacts?q=&role=&limit=&offset=`**

- `q` matches name, company, or the digits of a phone number.
- `role` is `dealer` or `truck_owner`.
- `limit` 1–100, default 25. `offset` default 0.
- Returns a page, sorted by name: `{ items, total, limit, offset, hasMore }`.

```json
{
  "items": [
    {
      "id": "69031c9c-2494-4bc3-ab1c-90420acb61fd",
      "brokerId": "aaaaaaaa-1111-4111-8111-111111111111",
      "name": "Shah Traders",
      "phone": "9876500001",
      "phoneNormalized": "9876500001",
      "companyName": "Shah Traders Pvt Ltd",
      "address": "Gondal Road, Rajkot",
      "roles": ["dealer"],
      "notes": null,
      "createdAt": "2026-12-08T22:48:14.317Z",
      "updatedAt": "2026-12-08T22:48:14.317Z",
      "shipmentCount": 0
    }
  ],
  "total": 1,
  "limit": 25,
  "offset": 0,
  "hasMore": false
}
```

**POST `/api/finance/contacts`** — `201`, returns the contact **without**
`shipmentCount`.

```json
{
  "name": "Shah Traders",
  "phone": "9876500001",
  "companyName": "Shah Traders Pvt Ltd",
  "address": "Gondal Road, Rajkot",
  "roles": ["dealer"]
}
```

Errors: `400` validation (name, phone, at least one role, phone with ≥ 6 digits).

**GET `/api/finance/contacts/:id`** — contact with `shipmentCount`; `404` if not
this broker's contact.

**PATCH `/api/finance/contacts/:id`** — any subset of the create fields. Use this
to add a role, for example `{ "roles": ["dealer", "truck_owner"] }`.

**GET `/api/finance/contacts/:id/account`** — full history:

```json
{
  "contact": { "id": "58a4…", "name": "Shah Traders", "roles": ["dealer"], "…": "…" },
  "totals": {
    "receivablePaise": 1000000,
    "payablePaise": 0,
    "dealerReceivedPaise": 9000000,
    "truckOwnerPaidPaise": 0,
    "netPaise": 1000000
  },
  "shipments": [
    {
      "id": "1df9c118-…",
      "referenceNumber": "SHP-261208-1DF9C1",
      "shipmentDate": "2026-12-08",
      "dealerFreightPaise": 10000000,
      "truckOwnerFreightPaise": 8000000,
      "status": "in_transit",
      "asDealer": true,
      "asTruckOwner": false,
      "balance": { "dealerOutstandingPaise": 1000000, "truckOwnerOutstandingPaise": 800000, "…": "…" }
    }
  ],
  "transactions": [
    {
      "id": "491e8784-…",
      "direction": "money_in",
      "kind": "payment",
      "amountPaise": 9000000,
      "paymentDate": "2026-12-08",
      "isReversed": false,
      "…": "…"
    }
  ]
}
```

`totals.netPaise` is only a convenience for this one contact. On screen, show
receivable and payable as separate numbers.

**POST `/api/finance/contacts/import`** — validated CSV import.

```json
{ "csv": "name,phone,company,address,roles\nShah Traders,9876500001,Shah Traders Pvt Ltd,Rajkot,dealer", "dryRun": true }
```

```json
{
  "dryRun": true,
  "total": 1,
  "created": 1,
  "duplicates": 0,
  "invalid": 0,
  "rows": [
    { "row": 2, "status": "created", "name": "Shah Traders", "phone": "9876500001" }
  ]
}
```

`dryRun` defaults to `true`. Show the preview, then send `false` to write. Rows
are never imported silently: each row is `created`, `duplicate` or `invalid`
with a `message`. `400` if the CSV has no header, missing `name`/`phone`, or no
data rows.

---

### 5.3 Trucks

**GET `/api/finance/trucks?q=&ownerContactId=&limit=`** — `q` matches the
normalised registration or owner name.

```json
[
  {
    "id": "a26acad0-…",
    "brokerId": "aaaaaaaa-…",
    "registrationNumber": "GJ 01 AB 1234",
    "registrationNormalized": "GJ01AB1234",
    "vehicleType": "10 wheeler",
    "ownerContactId": "1239ddfe-…",
    "ownerName": "Mahesh Transport",
    "ownerPhone": "9876500002",
    "notes": null,
    "createdAt": "2026-12-08T22:48:14.339Z"
  }
]
```

**POST `/api/finance/trucks`** — required `registrationNumber` and
`ownerContactId`; optional `vehicleType`, `notes`. Creates the
`truck_owner` role on that contact if missing. `409`-style duplicate is returned
as `400`: "A truck with this registration number already exists."

**GET/PATCH `/api/finance/trucks/:id`** — read or update. `404` for another
broker's truck.

Frontend flow for "Add truck": pick owner → `POST /trucks`. To fill the truck
picker for a shipment, call `GET /trucks?ownerContactId=<id>`.

A truck's owner **cannot** be changed once any shipment uses that truck. The
API returns `400` "This truck is used by a shipment, so its owner cannot be
changed…". Create a second truck for the new owner instead. A truck with no
shipments can still change owner.

---

### 5.4 Shipments

**GET `/api/finance/shipments?status=&contactId=&q=&limit=&offset=`** — returns a
page: `{ items, total, limit, offset, hasMore }`. Each item is a shipment plus
its balance. `contactId` matches the dealer **or** the truck owner. `limit` 1–100
(default 25).

```json
{
  "items": [
    {
      "id": "1df9c118-…",
      "referenceNumber": "SHP-261208-1DF9C1",
      "dealerName": "Shah Traders",
      "truckOwnerName": "Mahesh Transport",
      "truckRegistration": "GJ 01 AB 1234",
      "dealerFreightPaise": 10000000,
      "truckOwnerFreightPaise": 8000000,
      "status": "in_transit",
      "shipmentDate": "2026-12-08",
      "balance": {
        "grossDifferencePaise": 2000000,
        "dealerReceivedPaise": 9000000,
        "dealerOutstandingPaise": 1000000,
        "truckOwnerPaidPaise": 7200000,
        "truckOwnerOutstandingPaise": 800000,
        "…": "…"
      }
    }
  ],
  "total": 1,
  "limit": 25,
  "offset": 0,
  "hasMore": false
}
```

**POST `/api/finance/shipments`** — `201`, returns the full detail with four
milestones and `transactions: []`.

Required: `dealerContactId`, `truckOwnerContactId`, `truckId`,
`dealerFreightPaise`, `truckOwnerFreightPaise`.
Optional: `dealerInitialPercent` / `dealerRemainingPercent` (and the truck-owner
pair), `referenceNumber`, `goodsDescription`, `loadingLocation`,
`deliveryLocation`, `status`, `shipmentDate`, `deliveryDate`, `notes`.

- Send only `dealerInitialPercent: 90`; remaining becomes 10.
- Send none: both sides default to 90 / 10.
- Send both: they must add to 100, otherwise `400`.

```json
{
  "dealerContactId": "69031c9c-…",
  "truckOwnerContactId": "1239ddfe-…",
  "truckId": "a26acad0-…",
  "goodsDescription": "Cotton bales",
  "loadingLocation": "Rajkot",
  "deliveryLocation": "Surat",
  "dealerFreightPaise": 10000000,
  "truckOwnerFreightPaise": 8000000,
  "dealerInitialPercent": 90,
  "truckOwnerInitialPercent": 90
}
```

Send only the documented fields; unknown fields are ignored.

Response (trimmed):

```json
{
  "id": "f403878d-…",
  "referenceNumber": "SHP-261208-F40387",
  "dealerFreightPaise": 10000000,
  "truckOwnerFreightPaise": 8000000,
  "dealerInitialPercent": 90,
  "truckOwnerInitialPercent": 90,
  "status": "in_transit",
  "shipmentDate": "2026-12-08",
  "balance": {
    "grossDifferencePaise": 2000000,
    "dealerOutstandingPaise": 10000000,
    "truckOwnerOutstandingPaise": 8000000,
    "dealerInitialPaise": 9000000,
    "truckOwnerInitialPaise": 7200000,
    "…": "…"
  },
  "milestones": [
    {
      "side": "dealer_receivable",
      "sequence": 1,
      "name": "Initial payment from dealer",
      "amountPaise": 9000000,
      "percentage": 90,
      "status": "pending",
      "dueDate": null
    }
  ],
  "transactions": []
}
```

Errors: `404` dealer/owner not found; `400` truck belongs to another owner,
percentages do not add to 100, or duplicate reference number.

**GET `/api/finance/shipments/:id`** — detail: shipment fields, `balance`,
`milestones`, `transactions` (oldest first, including reversals).

**PATCH `/api/finance/shipments/:id`** — any of `status`, `goodsDescription`,
`loadingLocation`, `deliveryLocation`, `deliveryDate`, `notes`,
`dealerFreightPaise`, `truckOwnerFreightPaise`. At least one field required.
Percentages are **not** editable here.

```json
{ "status": "delivered", "deliveryLocation": "Surat", "notes": "Gate 3" }
```

Rules enforced by the database:

- Agreed freight cannot be reduced below money already received (dealer side) or
  already paid (owner side). Error:
  "Agreed dealer freight cannot be reduced below the money already received."
- When freight changes, open milestones on that side are recalculated to add up
  exactly to the new freight. Completed milestones keep their amount. If every
  milestone on that side is completed or cancelled, the change is refused.
- The dealer, truck owner and truck cannot change after any payment exists.
- Delivery date cannot be before the shipment date.
- A shipment cannot be deleted. To remove it from the working lists, set
  `status: "cancelled"`. It stays for audit and leaves outstanding lists. A
  wrong payment on a cancelled shipment can still be reversed.

---

### 5.5 Milestones

**PATCH `/api/finance/milestones/:id`** — any of `name`, `status`, `dueDate`,
`amountPaise`, `notes`.

```json
{ "name": "After unloading receipt", "status": "due", "dueDate": "2026-12-20" }
```

```json
{
  "id": "b18b56b3-…",
  "shipmentId": "f403878d-…",
  "side": "dealer_receivable",
  "sequence": 1,
  "name": "After unloading receipt",
  "amountPaise": 9000000,
  "percentage": 90,
  "status": "due",
  "dueDate": "2026-12-20",
  "completedAt": null,
  "notes": null
}
```

Milestone amounts on one side can never add up to more than the agreed freight
of that side. A change that would exceed it is rejected with `400`, and the
earlier amounts stay as they were. Completed milestone amounts are frozen.
Opening and completed milestones may add up to **less** than the freight when a
milestone is cancelled; balances never depend on milestones.

Setting `status: "completed"` fills `completedAt`. Milestones do not complete
automatically when a payment is recorded. A freight change recalculates the open
milestones automatically; completed amounts cannot be edited. Re-read the
shipment after a freight change instead of patching milestone amounts yourself.

---

### 5.6 Payments

**POST `/api/finance/payments`** — `201` for a new payment, `200` when the same
idempotency key returns the earlier one.

Required header: `Idempotency-Key: <unique value>`.
Required body: `shipmentId`, `direction`, `amountPaise`.

```http
POST /api/finance/payments
Content-Type: application/json
Idempotency-Key: 8f14e45f-ea9a-4a6c-9f0e-2b6f0d9e1a01
```

```json
{
  "shipmentId": "f403878d-…",
  "direction": "money_in",
  "amountPaise": 9000000,
  "paymentDate": "2026-12-08",
  "paymentMethod": "bank_transfer",
  "referenceNumber": "UTR12345"
}
```

Response:

```json
{
  "transaction": {
    "id": "491e8784-…",
    "shipmentId": "f403878d-…",
    "shipmentReference": "SHP-261208-F40387",
    "contactId": "69031c9c-…",
    "contactName": "Shah Traders",
    "direction": "money_in",
    "kind": "payment",
    "amountPaise": 9000000,
    "paymentDate": "2026-12-08",
    "paymentMethod": "bank_transfer",
    "referenceNumber": "UTR12345",
    "notes": null,
    "idempotencyKey": "8f14e45f-ea9a-4a6c-9f0e-2b6f0d9e1a01",
    "reversesTransactionId": null,
    "isReversed": false,
    "createdAt": "2026-12-08T22:48:14.385Z"
  },
  "duplicate": false
}
```

Repeat the same key (button tapped twice, network retry): the response is the
same transaction with `"duplicate": true`. Do not show a second entry.

`money_in` is always from the shipment's dealer. `money_out` is always to its
truck owner. The server derives the contact; the client does not send it.

Optional `kind: "adjustment"` is for a deliberate correction above the agreed
amount and requires `notes`. Normal screens should not offer it.

Errors:

```json
{
  "error": "This payment exceeds the agreed amount. Agreed: 10000000 paise. Already recorded: 9000000 paise. This payment: 2000000 paise. Use an adjustment with a note if this is intentional."
}
```

`400` overpayment, cancelled shipment, wrong contact, zero/negative amount;
`404` shipment not this broker's; `401` no session.

**Idempotency key rules for the UI:**

- Generate one UUID when the payment form opens.
- Reuse it for retries of that same submission.
- Generate a new key for a genuinely new payment.
- Never use a fixed key such as `"payment"`; the second real payment would be
  swallowed as a duplicate.

**GET `/api/finance/payments?shipmentId=&contactId=&direction=&limit=&offset=`**
— a page `{ items, total, limit, offset, hasMore }` of transactions, newest
first. `limit` 1–200 (default 50). Includes reversal rows so history is complete.
`direction` accepts `money_in` or `money_out`; any other value is `400`.

**POST `/api/finance/payments/:id/reverse`** — `{ "reason": "…" }` required.
`201` with the reversal transaction (`kind: "reversal"`,
`reversesTransactionId` set). The original row stays and becomes
`isReversed: true`. A second reversal returns `400`. There is no edit or delete
for a payment.

```json
{
  "transaction": {
    "kind": "reversal",
    "direction": "money_in",
    "amountPaise": 9000000,
    "paymentDate": "2026-12-08",
    "notes": "Amount was entered twice by mistake",
    "reversesTransactionId": "578cac35-…",
    "isReversed": false,
    "…": "…"
  },
  "duplicate": false
}
```

---

### 5.7 Outstanding lists

**GET `/api/finance/outstanding?side=receive|pay`**

- `side=receive` (default): shipments with dealer outstanding > 0.
- `side=pay`: shipments with truck-owner outstanding > 0.
- Optional: `contactId`, `minAmountPaise`, `limit` (1–500, default 100).
- `sort`: `oldest` (shipment date, default), `newest`, `amount_desc`,
  `amount_asc`.

```json
[
  {
    "shipmentId": "1df9c118-…",
    "referenceNumber": "SHP-261208-1DF9C1",
    "shipmentDate": "2026-12-08",
    "status": "in_transit",
    "contactId": "58a43450-…",
    "contactName": "Shah Traders",
    "contactPhone": "9876500001",
    "companyName": "Shah Traders Pvt Ltd",
    "agreedPaise": 10000000,
    "settledPaise": 9000000,
    "outstandingPaise": 1000000,
    "lastPaymentDate": "2026-12-08",
    "daysOutstanding": 0
  }
]
```

Cancelled shipments are excluded. Fully settled shipments are excluded. This is
one row per shipment; totals are on the dashboard.

---

### 5.8 Dashboard

**GET `/api/finance/dashboard`**

```json
{
  "broker": { "id": "aaaaaaaa-…", "businessName": "Patel Transport", "ownerName": "Ramesh Patel" },
  "totals": {
    "receivablePaise": 1000000,
    "payablePaise": 800000,
    "dealerReceivedPaise": 9000000,
    "truckOwnerPaidPaise": 7200000,
    "grossDifferencePaise": 2000000
  },
  "counts": {
    "contacts": 2,
    "trucks": 1,
    "shipments": 1,
    "activeShipments": 1,
    "receivablesPending": 1,
    "payablesPending": 1
  },
  "recentPayments": { "days": 30, "receivedPaise": 9000000, "paidPaise": 7200000 },
  "recentShipments": [
    {
      "id": "1df9c118-…",
      "referenceNumber": "SHP-261208-1DF9C1",
      "dealerName": "Shah Traders",
      "shipmentDate": "2026-12-08",
      "status": "in_transit",
      "dealerOutstandingPaise": 1000000,
      "truckOwnerOutstandingPaise": 800000
    }
  ]
}
```

`receivablePaise` sums only positive dealer outstanding amounts. `payablePaise`
sums only positive truck-owner outstanding amounts. Show them separately. A
linked contact can appear in both lists.

### 5.9 CSV export

**GET `/api/finance/export?type=outstanding_receive`** (or `outstanding_pay`,
or `transactions`). Returns `text/csv; charset=utf-8` with a UTF-8 BOM for Excel.
Amount columns are integer paise. Optional `contactId`.

---

## 6. Recipes

### Create a shipment (the simple workflow)

1. Dealer: search (`GET /contacts?q=`) or create (`POST /contacts`).
2. Truck owner: same.
3. Truck: `GET /trucks?ownerContactId=<ownerId>` or `POST /trucks`.
4. Ask for the two amounts in rupees. Convert with `rupeesToPaise`.
5. Optional advanced: initial percentages per side.
6. `POST /shipments`. On success, open the returned shipment.

### Record a payment

1. From a shipment or an outstanding row, read
   `balance.dealerOutstandingPaise` or `balance.truckOwnerOutstandingPaise`.
2. Show the amount field with a maximum of that outstanding.
3. Generate one idempotency key with `crypto.randomUUID()`.
4. `POST /payments` with `direction: "money_in"` for the dealer, `"money_out"`
   for the owner.
5. On `201` or `200`, refresh the shipment detail. Do not add the amount twice.
6. On `400`, show `error` and keep the form values.

### Search a dealer or truck owner

`GET /contacts?q=<typed text>` on each pause (debounce ~250 ms). Read the
`items` array from the page object. The search covers name, company and phone
digits. Use `role=dealer` or `role=truck_owner` to narrow. If nothing matches,
offer "Create new contact" with the typed name and phone filled in.

### Account history

`GET /contacts/:id/account`. Show the contact header, then two totals columns,
then shipments (each with its own balance), then transactions. Mark reversed
rows clearly.

---

## 7. Errors and states

Error body shapes:

```json
{ "error": "Shipment not found." }
```

```json
{
  "error": "Some values are not valid.",
  "details": [
    { "path": "phone", "message": "String must contain at least 1 character(s)" },
    { "path": "roles", "message": "Select at least one role." }
  ]
}
```

Map `details[].path` to form fields when present. Otherwise show `error` as a
single message. These messages are written for the broker; show them as they are.

| Status | UI behaviour |
| --- | --- |
| 400 | keep the form open, show the message, focus the first field in `details` |
| 401 | send the user to `/login` (session expired) |
| 403 | hide write actions for `viewer`; show "Your role is read-only." |
| 404 | show "This record was not found." and offer a back link; it may belong to another business |
| 409 | reload the record; it may already exist |
| 429 | wait `retryAfterSeconds`, then retry once; do not loop |
| 500 | show "The change was not saved. Please try again." and keep the form values |

Loading, empty and error states:

- **Loading:** show skeleton rows for lists and a disabled submit button with
  "Saving…" for forms. Disable the button immediately to prevent double submits
  (the idempotency key is the second line of defence).
- **Empty:** "No contacts yet. Add your first dealer or truck owner." Never show
  a zero total as if it were missing data.
- **No outstanding money:** "Nothing pending." Do not show an empty table.
- **Error:** one clear message plus a retry button. Do not clear the form.
- **Network failure:** retry the *same* payment request with the *same*
  idempotency key. This is safe and returns the original if it succeeded.

Display rules that prevent real money mistakes:

- Never show a single "balance". Show "To receive" and "To pay" separately.
- A reversed payment must stay visible, marked "Reversed – <reason>".
- Do not offer edit or delete on a transaction. Offer "Reverse".
- Do not calculate balances in the browser. Use `balance` from the API.
- One payment = one submission. Never send the amount twice for a retry.

---

## 8. Setup

### Environment variables

Copy `.env.example` to `.env.local`. There are no finance-specific secrets.

| Variable | Needed | Purpose |
| --- | --- | --- |
| `AUTH_SECRET` | production, recommended everywhere | signs the session cookie; at least 16 characters, use a long random value |
| `DATABASE_URL` | production | PostgreSQL/Supabase connection string. Empty = local embedded Postgres |
| `DATABASE_SSL` | optional | set `disable` only for a local non-TLS Postgres |
| `AUTH_PROVIDER` | optional | `local` (default) or `supabase` |
| `NEXT_PUBLIC_SUPABASE_URL` | only for Supabase Auth | public project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | only for Supabase Auth | public anon key |
| `SEED_PASSWORD` | optional | password for the demo seed script |

Never put a Supabase service-role key in this app or in `NEXT_PUBLIC_*`.

### Connect a real Supabase project

1. Create the project in the Supabase dashboard (not done by this work).
2. Open **Project Settings → Database → Connection string → URI**. Use the
   session pooler URI for serverless hosting.
3. Put it in `.env.local` as `DATABASE_URL=...`, or in the Vercel project
   environment variables. Do not commit it.
4. Apply migrations (next section).
5. Set `AUTH_SECRET` to a long random value.
6. To use Supabase Auth instead of local passwords: set `AUTH_PROVIDER=supabase`
   and the two public Supabase values. RLS does not depend on the auth provider.

### Apply migrations

Migrations are plain SQL and run in filename order:

- `0001_init.sql` — auth/organisation base, RLS helpers
- `0002_profile_email.sql`
- `0003_finance.sql` — finance tables, triggers, policies, balance function
- `0004_shipment_guard.sql` — protection after payments
- `0005_finance_production.sql` — milestone reconciliation, no shipment delete,
  reversal after cancellation
- `0006_backend_readiness.sql` — truck-owner change guard, milestone total guard

Local: nothing to do. The first connection creates `.data/pglite` and applies all
migrations automatically.

Supabase, option A: install the Supabase CLI, link the project, then
`supabase db push`.

Supabase, option B: open the SQL editor and run the files in order, one at a
time. Do not skip `0001`, because `0003` depends on its helpers and tables.
Run `0006` last.

Verify: `select id from app_migrations order by id;` should list all six files.
Each migration replaces functions from the previous one, so the order matters.
The full production procedure (RLS checks, backups, real concurrency test) is in
[`docs/PRODUCTION_SETUP.md`](PRODUCTION_SETUP.md).

### Create the first broker

1. Visit `/register`, create the user and business (this creates the
   organisation, the owner membership and the session).
2. While signed in, call `PUT /api/finance/broker` with `ownerName` and `phone`.
   A finance screen can do this as onboarding step one.
3. Now create contacts, trucks and shipments.

Until step 2, every finance route returns `400` "Business setup is not complete."

### Run tests and start the app

```bash
npm install
npm test            # domain, RLS and finance tests; real-PostgreSQL tests skip
npm run typecheck
npm run build
npm run seed        # optional demo fuel/fleet data
npm run dev         # http://127.0.0.1:3000
```

Reset the local database: `npm run db:reset`. This deletes `.data/pglite` and
seeds the demo fleet again. It also removes any finance data you created locally.

### Deploy later

- Deploy the Next.js app to Vercel.
- Set `DATABASE_URL` and `AUTH_SECRET` in the hosting environment.
- **Do not rely on the embedded database in production.** PGlite writes to the
  local filesystem, which serverless hosts do not keep between requests. Without
  `DATABASE_URL`, the deployment will not work correctly.
- Use the Supabase pooler connection string, not a direct 5432 connection, if
  the host has connection limits.
- After deploying, sign in, complete the broker profile, and make one test
  shipment and payment.
- Not configured: custom domain, backups, monitoring.
- Rate limiting is in memory per server instance, so it does not coordinate
  across several instances. See `docs/PRODUCTION_SETUP.md` §7.

---

## 9. What is not built (do not fake it in the UI)

- No finance screens, charts or forms.
- No Supabase project, deployment or live authentication test.
- Google sign-in is implemented but not tested with real credentials.
- No historical Excel import of shipments or payments (contacts only).
- No automatic milestone completion, statements, invoices, PDF, GST or TDS.
- No notifications, WhatsApp or SMS.
- No file upload; CSV is posted as text.
- No multi-user invite flow beyond the existing organisation code.
- No audit-log viewer API. Audit rows are written but not exposed.

When a feature is missing, show an honest message such as "Coming soon" and do
not calculate the missing value in the browser.
