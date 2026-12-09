# Finance UI — Phase 2

The first screens of the broker finance product. Built for brokers who are more
comfortable with a phone than a desktop dashboard.

**Status:** Phase 2 only. Layout, navigation, dashboard and business setup.
Owners, trucks, shipments, payments and the summary are placeholders and are
built in Phases 3 and 4.

---

## 1. Where it lives

Everything is under `/finance`, with its own shell. The existing fuel and GPS
pages (`/overview`, `/vehicles`, …) are unchanged.

| Route | State |
| --- | --- |
| `/finance` | Dashboard — built |
| `/finance/start` | Business setup — built |
| `/finance/shipments`, `/finance/shipments/new` | Placeholder |
| `/finance/money` | Placeholder |
| `/finance/trucks`, `/finance/owners` | Placeholder |
| `/finance/summary` | Placeholder |

After sign-in, `/` and the login/register actions now send the user to
`/finance`. New users land on `/finance/start` because the finance profile does
not exist yet.

## 2. Rules the UI follows

- **Four money meanings, never mixed.** Blue = to receive, red = to pay, green =
  received, orange = paid. No single "balance" is shown anywhere.
- **Every amount comes from the backend.** The dashboard reads
  `dashboardSummary()`, which uses the database balance function. The browser
  never adds or subtracts money.
- **Paise in, rupees out.** API amounts are integer paise; `formatPaise` renders
  rupees with Indian grouping.
- **Large targets.** Phone bottom bar items are 64px high, primary buttons 56px,
  inputs 56px. Base text 17px, page titles up to 30px.
- **Plain words.** "To receive", "To pay", "Advance paid", "Shipments". No
  "ledger", "receivable", "payable" or "milestone" in the interface.
- **One place for text.** Labels live in `lib/finance/ui.ts`, so Hindi or Gujarati
  can be added later by translating that file.
- **No charts, no animation** beyond a loading skeleton.

## 3. Business setup

Fields: business name, owner's name, phone number.

- Business name is stored on the organisation through the existing
  `updateOrganization` service, with the current GSTIN, city and state passed
  back unchanged.
- Owner name and phone are stored with the existing `registerBroker` service.
- Phone accepts `98765 43210` or `+91 98765 43210`; the last 10 digits are kept
  and must start with 6–9.
- Only `owner` and `manager` can save. A viewer sees a read-only message.
- The screen is skipped when the finance profile already exists.

No schema, migration, policy or financial rule was changed for the UI.

## 4. Dashboard

- Four large cards: to receive, to pay, received in 30 days, paid in 30 days.
- Four large actions: new shipment, record money, add truck owner, add truck.
- The five newest open shipments, each with "To receive" and "To pay" shown
  separately.
- Empty state explains the first step and offers "New shipment".
- If the finance profile is missing, the page redirects to `/finance/start`.

## 5. How to check it locally

```bash
npm run dev            # http://127.0.0.1:3000
# register a user, then /finance redirects to /finance/start
```

Useful widths: 360–390px (phone) and 1280px (office desktop).

## 6. Not built yet, by design

- Owner, truck, shipment and payment screens (Phases 3 and 4).
- Expenses. The ledger records only money received and money paid. This stays
  out until a typed ledger entry exists on the backend.
- Milestones in the UI. Balances never depend on them.
- CSV import and export screens.
