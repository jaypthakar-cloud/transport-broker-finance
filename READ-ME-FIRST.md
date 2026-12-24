# Read Me First: How Your Website Code Works

This guide explains your website from the ground up in plain English. Every file path named below comes from `CLEAN-FILE-LIST.txt` and is part of the live running app.

---

## 1. What This App Is

This website is a digital money book (ledger) and fleet tool for a truck broker. It helps you track shipments, dealers who owe you money, truck owners you owe money to, trucks, drivers, expenses, and payments. The screen works in three languages: English, Hindi, and Gujarati. Every company gets its own locked area in the database so one company can never see or edit another company's records.

---

## 2. How a Request Travels

Follow this path from left to right to see what happens when someone opens the site and saves a payment:

1. **Browser lands at the front door:** `app/page.tsx` checks if the visitor is signed in, wrapped in the shared page shell `app/layout.tsx` and styles `app/globals.css`.
2. **Login and session check:** If not signed in, the visitor is sent to `app/login/page.tsx`. Submitting the form runs `app/auth-actions.ts`, which calls `lib/auth/provider.ts`. That creates a server session row using `lib/auth/sessions.ts` and stores a signed browser cookie (a small saved pass) using `lib/auth/session.ts`.
3. **Who is asking:** On every protected page, `lib/auth/context.ts` reads the session, looks up the user's company and role, and passes that context to the page.
4. **The page loads data:** For example, `app/finance/layout.tsx` draws the outer frame, and `app/finance/money/page.tsx` fetches balances and shipments from `lib/finance/reports.ts`, `lib/finance/payments.ts`, and `lib/finance/shipments.ts`.
5. **Components draw the screen:** `app/finance/money/page.tsx` hands that data to `components/money-form.tsx`, `components/money-actions.tsx`, and `components/finance-ui.tsx` to build the buttons, tables, and form inputs on screen.
6. **Saving a change:** When you submit the payment form, the browser runs the server action (a function that runs safely on your server, not in the browser) `recordPaymentAction` in `app/finance/data-actions.ts`. It checks the numbers, calls `lib/finance/payments.ts` and `lib/finance/schemas.ts`, and opens a database session via `lib/db/connection.ts`.
7. **Database table:** `lib/db/connection.ts` sends the SQL query to the `transactions` table (and updates `payment_milestones` and `shipments`), all defined in `supabase/migrations/0003_finance.sql`.

---

## 3. The Folders (One Line Each)

- `app/` — All web pages, layout frames, API routes, and server actions; open this when changing a screen's layout, URL, or save action.
- `components/` — Reusable visual building blocks (buttons, forms, navigation bars, maps, tables); open this when changing how things look across multiple pages.
- `lib/` — The business brain (auth, database connection, money math, validation rules, translations, and data queries); open this when changing calculations, rules, or word lists.
- `supabase/migrations/` — Numbered SQL setup files that create and update database tables and security rules; open this to see what data is stored or how security policies work.
- `scripts/` — Helper scripts run from the command line (`scripts/seed.ts`, `scripts/migrate-remote.ts`, `scripts/seed-remote.ts`); open this to see how demo data or remote database setup runs.
- `public/` — This folder does not exist in this project right now; global CSS lives in `app/globals.css`, and icons are drawn as inline SVG code inside `components/finance-icon.tsx` and `components/icon.tsx`.
- Root config files (`package.json`, `next.config.mjs`, `postcss.config.mjs`, `tsconfig.json`, `next-env.d.ts`) — Project settings, installed libraries, and command shortcuts; open `package.json` to see available commands like build and seed.

---

## 4. The Ten Files That Matter Most (Read in This Order)

1. `package.json`
   Lists the project's installed packages and the exact terminal commands used to run, type-check, build, and seed the app.
   Look for `"scripts"` at the top to see what commands start or set up the app.

2. `app/page.tsx`
   Acts as the entry gate for `/` and sends each visitor either to the dashboard or to the login page.
   Look for `getAppContext()` and `redirect(...)` inside its 7 lines.

3. `app/login/page.tsx`
   Draws the sign-in screen with language switching, email/password fields, and optional Google sign-in.
   Look for `loginAction` on the `<form>` tag to see where the button sends your login details.

4. `lib/auth/context.ts`
   Identifies who is signed in, which company they belong to, and whether their role allows saving changes.
   Look for `requireContext()` and `requireWritable()` — almost every finance page calls one of these first.

5. `lib/db/connection.ts`
   Connects the app to either the local built-in database or a hosted Postgres database and applies security rules on every query.
   Look for `withUserContext()` to see how every query is locked to the signed-in user.

6. `supabase/migrations/0003_finance.sql`
   Creates the core truck-broker finance tables, triggers, and company isolation rules.
   Look for the `create table` blocks (`brokers`, `contacts`, `trucks`, `shipments`, `payment_milestones`, `transactions`) and `create policy` lines.

7. `app/finance/layout.tsx`
   Wraps every `/finance` screen with the chosen language cookie, left sidebar, top header, and mobile bottom bar.
   Look for `LangProvider`, `FinanceSidebar`, `FinanceHeader`, and `FinanceMobileNav`.

8. `app/finance/page.tsx`
   Builds the main home dashboard showing cash received, paid, to receive, to pay, expenses, and recent shipments.
   Look for `dashboardData(ctx)` and the `<SummaryCard>` blocks.

9. `app/finance/data-actions.ts`
   Handles every save and delete button across shipments, money payments, trucks, people, and expenses.
   Look for `createShipmentAction`, `recordPaymentAction`, `saveExpenseAction`, `addTruckAction`, and `addOwnerAction`.

10. `lib/finance/words.ts`
    Holds the English, Hindi, and Gujarati words shared across the finance screens.
    Look at the `WORDS` dictionary to see how one short key maps to all three languages.

---

## 5. Where Each Screen Comes From

- **Login** — Page: `app/login/page.tsx` | Main components: `components/ui.tsx` and `components/language-selector.tsx` (submits to `app/auth-actions.ts`).
- **Home dashboard** — Page: `app/finance/page.tsx` (inside `app/finance/layout.tsx`) | Main components: `components/finance-ui.tsx`, `components/finance-nav.tsx`, and `components/finance-header.tsx`.
- **Shipments** — Pages: `app/finance/shipments/page.tsx` and `app/finance/shipments/new/page.tsx` | Main components: `components/finance-ui.tsx` and `components/form-check.tsx`.
- **Money** — Page: `app/finance/money/page.tsx` | Main components: `components/money-form.tsx`, `components/money-actions.tsx`, and `components/finance-ui.tsx`.
- **Expenses** — Pages: `app/finance/expenses/page.tsx`, `app/finance/expenses/new/page.tsx`, and `app/finance/expenses/[id]/page.tsx` | Main components: `app/finance/expenses/expense-form.tsx` and `components/finance-ui.tsx`.
- **People** — Pages: `app/finance/people/page.tsx`, `app/finance/owners/page.tsx`, `app/finance/dealers/page.tsx`, and `app/finance/people/[contactId]/page.tsx` | Main components: `app/finance/people/add-person.tsx`, `components/finance-ui.tsx`, and `components/t.tsx`.
- **Trucks** — Page: `app/finance/trucks/page.tsx` | Main components: `components/finance-ui.tsx` and `components/form-check.tsx`.
- **Settings** — Pages: `app/finance/profile/page.tsx` (finance profile and language) and `app/(dash)/settings/page.tsx` (company details, team members, and GPS/fuel hardware) | Main components: `components/finance-ui.tsx` and `components/t.tsx` on `app/finance/profile/page.tsx`; `components/ui.tsx` and `components/flash.tsx` on `app/(dash)/settings/page.tsx`.

---

## 6. Where the Data Is Stored

Every table is created by SQL files inside `supabase/migrations/`:

**Created in `supabase/migrations/0001_init.sql`:**
- `auth.users` — Login accounts (user ID and email address).
- `auth.local_credentials` — Encrypted password hashes for email-and-password sign-in.
- `organizations` — Company profiles (name, GSTIN, city, state, contact phone).
- `profiles` — Individual user display names and phone numbers (email added by `supabase/migrations/0002_profile_email.sql`).
- `organization_members` — Links each user to a company and assigns a role (`owner`, `staff`, or `viewer`, updated in `supabase/migrations/0008_auth_roles_and_signins.sql` and `supabase/migrations/0009_authenticated_role_set.sql`).
- `drivers` — Driver names, phone numbers, and licence numbers.
- `vehicles` — Fleet trucks with registration, fuel type, tank capacity, and expected mileage.
- `gps_devices` — GPS tracker hardware registered to vehicles, plus hashed device tokens.
- `fuel_sensors` — Fuel tank sensor hardware registered to vehicles.
- `trips` — Logged truck trips with start/end times and distance.
- `gps_readings` — Raw GPS location and odometer points sent by trackers.
- `fuel_readings` — Fuel tank level readings in litres.
- `refuelling_events` — Fuel fill-up records with litres and receipt cost.
- `fuel_consumption_records` — Daily, weekly, and monthly expected-vs-actual diesel calculations.
- `anomalies` — Detected fuel theft, refuel mismatch, or GPS outage alerts.
- `notifications` — Alert notifications linked to anomalies.
- `device_health_logs` — Tracker online status, battery, and signal health checks.
- `audit_logs` — History log of important actions across the app.
- `app_migrations` — Tracks which SQL migration files have already been applied.

**Created in `supabase/migrations/0003_finance.sql`:**
- `brokers` — Truck broker profile and saved language preference for each company.
- `contacts` — Customers (dealers) and truck owners with phone numbers and roles.
- `trucks` — Trucks registered in the finance book, each linked to an owner contact.
- `shipments` — Booked loads tying a dealer, truck owner, truck, and agreed freight amounts together (with status and overpayment guards strengthened in `supabase/migrations/0004_shipment_guard.sql`, `supabase/migrations/0005_finance_production.sql`, and `supabase/migrations/0006_backend_readiness.sql`).
- `payment_milestones` — Initial and remaining payment targets for each shipment.
- `transactions` — Append-only money-in and money-out payment entries, plus reversal rows when a mistake is undone.

**Created in `supabase/migrations/0007_sessions.sql`:**
- `auth.sessions` — Active server-side login sessions so signing out invalidates cookies right away.

**Created in `supabase/migrations/0008_auth_roles_and_signins.sql`:**
- `auth.login_attempt_counters` — Counts failed sign-in attempts per email to lock out repeated bad guesses.
- `auth.sign_in_attempts` — Audit trail of recent sign-in successes, bad passwords, and lockouts.

**Created in `supabase/migrations/0010_expenses.sql`:**
- `expenses` — Daily operating costs (`diesel`, `driver`, `maintenance`, `toll`, `office`, `other`) stored in paise.

---

## 7. Three Small Exercises (Read Only — Do Not Edit Yet)

1. **Add one plain word to the screen:**
   Open `lib/finance/words.ts` and look between lines 13 and 329 inside `WORDS`. Each entry looks like `truck_word: { en: "Truck", hi: "ट्रक", gu: "ટ્રક" }`. To add a word, you would add one new key with `en`, `hi`, and `gu` strings, then show it in a page or component with `<W k="your_key" />` from `components/finance-ui.tsx`.

2. **Change a colour:**
   Open `app/globals.css` and look at lines 10 to 37 inside `:root`. The main blue accent is `--color-primary: #1D4ED8` on line 11, and the page background is `--color-background: #F4F6FA` on line 27. Also check lines 23 to 26 of `components/finance-ui.tsx`, where `btnPrimary` sets the blue button color `#1D4ED8`.

3. **Check that a save still works:**
   Pick a form such as `components/money-form.tsx` or `app/finance/expenses/expense-form.tsx`. Notice it uses `CheckForm` from `components/form-check.tsx` to check required fields in the browser, then sends data to `app/finance/data-actions.ts` (`recordPaymentAction` or `saveExpenseAction`), which validates inputs with `lib/finance/schemas.ts`, writes to Postgres, and redirects back so `app/finance/flash-notice.tsx` shows a green success box or red error box. To verify nothing broke after any change, run `npm run typecheck` and `npm run build` (from `package.json`), then open that screen in the browser and submit one test record.

---

## 8. The Rules of This Codebase

- **Language strings:** Shared finance labels live in `lib/finance/words.ts` (shown via `<W>` or `useW()` in `components/finance-ui.tsx`), and longer UI phrases or error messages live in `lib/finance/translations.ts` (shown via `createTranslator` or `useLangText` in `components/t.tsx`), while `app/language/route.ts` and `components/lang-provider.tsx` keep the `app_language` choice in sync.
- **Company data separation:** Every signed-in request goes through `lib/auth/context.ts` and runs SQL inside `withUserContext()` in `lib/db/connection.ts`, which sets `app.user_id` and switches to the `authenticated` Postgres role so Row Level Security (database-level row filtering) in `supabase/migrations/0001_init.sql`, `supabase/migrations/0003_finance.sql`, and `supabase/migrations/0010_expenses.sql` only lets a user see their own company's rows.
- **Money formatting:** Money is always stored and calculated as whole integer paise (1 rupee = 100 paise) in `lib/finance/money.ts` using `BigInt` math for splits, and formatted into Indian rupee grouping (`1,00,000`) by `formatPaise` in `lib/finance/money.ts` plus helpers in `lib/finance/amount.ts` and `lib/finance/ui.ts`.
- **Save error checking:** Forms check basic rules in the browser via `components/form-check.tsx`, server actions in `app/finance/data-actions.ts` and schemas in `lib/finance/schemas.ts` validate every value on the server, `lib/action-utils.ts` turns thrown errors into readable messages, and `app/finance/flash-notice.tsx` renders the final green or red banner.
