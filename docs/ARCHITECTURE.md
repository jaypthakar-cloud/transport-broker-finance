# Architecture

## 1. Shape of the system

```
┌─────────────────────────── Browser (fleet owner, manager, viewer) ───────────────────────────┐
│  Next.js App Router pages (server components) + a few client components (charts, map)        │
└───────────────────────────────────────┬─────────────────────────────────────────────────────┘
                                        │ server actions / route handlers (Node runtime)
┌───────────────────────────────────────▼─────────────────────────────────────────────────────┐
│ lib/services/*        use cases: vehicles, drivers, telemetry, refuelling, intelligence,     │
│                       anomalies, dashboard, devices, organisation                           │
│ lib/domain/*          pure maths: fuel consumption, distance, refueling, anomaly rules      │
│ lib/db/connection.ts  one SQL dialect, two drivers, per-request RLS user context            │
└───────────────────────────────────────┬─────────────────────────────────────────────────────┘
                                        │ SQL (parameterised)
┌───────────────────────────────────────▼─────────────────────────────────────────────────────┐
│ PostgreSQL  —  schema + Row Level Security policies (supabase/migrations/0001_init.sql)      │
│   local: embedded PGlite (.data/pglite)      production: Supabase / managed Postgres         │
└───────────────────────────────────────▲─────────────────────────────────────────────────────┘
                                        │ HTTP ingestion (bearer device token)
┌───────────────────────────────────────┴─────────────────────────────────────────────────────┐
│ GPS trackers (any vendor)   ·   fuel-level sensors (capacitive, ultrasonic, OBD, manual)     │
└─────────────────────────────────────────────────────────────────────────────────────────────┘
```

Three rules hold the design together:

1. **The calculation engine never touches the database or React.** `lib/domain/*` is pure
   TypeScript and is covered by unit tests. The same functions could run in a nightly
   job, a CLI or an edge function.
2. **Tenant isolation is a database guarantee, not an application convention.** Every
   business table carries `org_id`; RLS policies filter on membership.
3. **Provenance is a first-class field.** Every reading stores `source`
   (`manual | simulated | gps_device | fuel_sensor | ecu`) and `quality`
   (`good | estimated | suspect | invalid`), so the UI can never present an estimate as
   a measurement.

---

## 2. Data model

All tables live in `public`; helper functions in `app`; the minimal auth user table in
`auth` (Supabase provides the real one).

### Tenancy and people

| Table | Purpose | Key columns |
| --- | --- | --- |
| `organizations` | A fleet business (tenant) | `id`, `name`, `gstin`, `city`, `state` |
| `organization_members` | Who can see a tenant, and with which role | `org_id`, `user_id`, `role` (`owner\|manager\|viewer`) |
| `profiles` | Display name and phone for a user | `id` → `auth.users` |
| `audit_logs` | Who changed what, when | `org_id`, `user_id`, `action`, `entity`, `entity_id`, `details` |

### Fleet

| Table | Purpose | Key columns |
| --- | --- | --- |
| `vehicles` | The truck itself; usable with zero hardware | `registration_number`, `manufacturer`, `model`, `manufacturing_year`, `category`, `fuel_type`, `tank_capacity_litres`, `expected_mileage_kmpl`, `assigned_driver_id`, `status`, `odometer_km`, `last_lat/lng`, `last_seen_at` |
| `drivers` | Driver profile | `name`, `contact_number`, `license_number`, `status`, `is_active` |
| `trips` | A journey, manual or simulated | `vehicle_id`, `driver_id`, `started_at`, `ended_at`, `distance_km`, `data_source` |

Driver ↔ vehicle is stored once, on `vehicles.assigned_driver_id`. The assignment is
derived for drivers, which removes a circular foreign key and a source of contradiction.

### Hardware registry

| Table | Purpose | Key columns |
| --- | --- | --- |
| `gps_devices` | Any GPS tracker or vendor feed | `provider`, `external_id`, `protocol`, `api_key_hash`, `connectivity_status`, `last_communication_at` |
| `fuel_sensors` | Any fuel-level sensor | `sensor_type`, `external_id`, `protocol`, `calibration` (JSONB), `api_key_hash` |
| `device_health_logs` | Ingestion and outage history | `device_type`, `status`, `last_seen_at`, `gap_minutes`, `details` |
| `gps_readings` | Position pings | `recorded_at`, `lat`, `lng`, `speed_kmh`, `odometer_km`, `distance_delta_km`, `source`, `quality` |
| `fuel_readings` | Tank level | `recorded_at`, `fuel_litres`, `tank_percentage`, `temperature_c`, `source`, `quality` |

Hardware is optional everywhere: `vehicles` has no device foreign key, and readings are
joined by vehicle. `provider`/`protocol` are free text so a new vendor never needs a
migration.

### Money and intelligence

| Table | Purpose | Key columns |
| --- | --- | --- |
| `refuelling_events` | A purchase claim and its verification | `claimed_litres`, `measured_litres`, `variance_litres`, `variance_percent`, `price_per_litre`, `total_amount`, `receipt_url`, `verification_status` |
| `fuel_consumption_records` | Stored engine output per period | `period_type` (`trip\|day\|week\|month`), `period_start`, `distance_km`, `expected_litres`, `actual_litres`, `variance_litres`, `quality` |
| `anomalies` | Detection findings + investigation workflow | `category`, `severity`, `status`, `observed_value`, `expected_value`, `difference`, `message`, `evidence`, `dedupe_key` |
| `notifications` | In-app feed for high-severity findings | `anomaly_id`, `severity`, `is_read` |

### Indexes and integrity

- `vehicles (org_id)`, `vehicles (assigned_driver_id)`, `vehicles unique (org_id, registration_number)`
- `gps_readings unique (vehicle_id, recorded_at)` — duplicate pings cannot be stored twice
- `fuel_readings unique (vehicle_id, recorded_at, source)` — a sensor and a manual dip can coexist
- `fuel_consumption_records unique (vehicle_id, period_type, period_start)` — recomputation is an upsert, never a duplicate
- `anomalies unique (org_id, dedupe_key)` — re-running detection does not spam alerts
- `updated_at` triggers on all mutable tables; `CHECK` constraints for ranges
  (tank capacity > 0, mileage > 0, lat/lng bounds, percentage 0–100, non-negative readings)

---

## 3. Tenant isolation

Every request that reads or writes business data runs inside
`withUserContext(userId, fn)`:

```sql
begin;
select set_config('app.user_id', $1, true);   -- the signed-in user
set local role authenticated;                  -- RLS now applies
-- ... the service's queries ...
commit;
```

Policies use `app.current_user_id()`, `app.is_org_member(org_id)` and
`app.can_write(org_id)` (owner or manager). A SQL function is `security definer` only
where it must read `organization_members` to answer the question.

Consequences:

- A viewer (`viewer` role) can read everything in their organisation and write nothing.
- A user asking for another organisation's rows gets **zero rows**, not an error.
- Forged `org_id` values in a request body cannot be written: the `INSERT` policy checks
  membership of the target organisation.

`withSystemTransaction()` deliberately bypasses RLS and is used only for:

- registration bootstrap (creating a user, organisation, membership),
- device ingestion (after the bearer token has been verified, scoped to the device's org),
- seeding.

The device ingestion path is the only place that trusts a non-user credential, and the
token maps to exactly one device and one vehicle.

Tested in `lib/db/__tests__/rls.test.ts` against the real schema: two organisations,
direct filters, forged inserts, viewer write attempts, cross-tenant reading.

---

## 4. Fuel Intelligence engine

`lib/domain/fuel.ts` — pure, unit tested.

```
expectedLitres = distanceKm / expectedMileageKmpl
actualLitres   = openingLitres + fuelAddedLitres − closingLitres
varianceLitres = actualLitres − expectedLitres        (+ = excess consumption)
```

Worked example used in tests and in the UI help panel:

| Input | Value |
| --- | --- |
| Opening fuel | 100 L |
| Distance | 200 km |
| Expected mileage | 4 km/l |
| Fuel added | 0 L |
| Closing fuel | 40 L |
| **Expected** | **50 L** |
| **Actual** | **60 L** |
| **Difference** | **+10 L excess (20%)** |

Rules that keep the output honest:

| Situation | Behaviour |
| --- | --- |
| Opening or closing reading missing | `actualLitres = null`, quality `insufficient` — never guessed |
| Closing > opening + refuelled | Negative consumption is impossible: rejected with a warning |
| Reading above tank capacity | Warning about calibration, not silently accepted |
| Variance ≤ 10% or ≤ 2 L | `on_target` — measurement noise is not theft |
| Both ends sensor-measured, quality `good` | Record quality `verified` |
| Manual or simulated readings | Record quality `estimated`, with a warning attached |
| Zero distance | Mileage cannot be computed; no division by zero |

**Distance source precedence** (`lib/services/intelligence.ts`): if the period contains
GPS pings, distance = sum of accepted GPS segment distances; otherwise distance = sum of
logged trips. They are never added together, which would double count. Odometer deltas
are available where hardware reports them (`distanceFromOdometer`).

---

## 5. Distance from GPS

`lib/domain/distance.ts`. Raw pings are cleaned before summing:

1. Invalid coordinates (out of range, `0,0` null island) → dropped.
2. Same timestamp → duplicate, dropped.
3. Identical position → contributes nothing.
4. Implied speed above 140 km/h → treated as a device jump, segment ignored.
5. Gap above 6 hours → segment ignored (device offline, or the truck was transported).
6. Segment shorter than 5 m → standing still.

The result reports `acceptedSegments`, per-reason rejection counts and a
`lowConfidence` flag, so a "0 km" day can be distinguished from a broken device.

---

## 6. Anomaly rules

`lib/domain/anomalies.ts`. Every alert carries `observed_value`, `expected_value`,
`difference`, `unit`, `severity`, `evidence` (JSONB) and a stable `dedupe_key`.

| Category | Trigger | Default severity |
| --- | --- | --- |
| `fuel_level_drop` | Level falls ≥ 15 L (and ≥ 10% of tank) between consecutive readings ≤ 30 min apart | medium → critical |
| `stationary_fuel_loss` | Fuel decreases while GPS says the vehicle was parked | medium → critical |
| `excess_consumption` | Period variance ≥ 10 L **and** ≥ 10% over expectation | medium → critical |
| `refuel_mismatch` | Claimed litres differ from the measured tank rise beyond 5% / 2 L, or exceed tank capacity | medium / high |
| `erratic_fuel_fluctuation` | ≥ 3 direction reversals within an hour with small amplitude (sensor fault pattern) | low |
| `fuel_sensor_disconnected` | No sensor data for 8 h on a vehicle that owns a sensor | medium → high |
| `gps_disconnected` | No GPS data for 8 h on a vehicle that owns a tracker | medium → high |
| `mileage_deviation` | Measured km/l is ≥ 15% worse than the vehicle's expected mileage over ≥ 50 km | medium → high |

Rules are gated so hardware-free trucks are not permanently "disconnected", and every
message names the alternative explanations (sensor fault, calibration drift, missing
refuelling event, terrain/load). Statuses: `open → acknowledged → investigating →
resolved | dismissed`, with `resolution_note` and `acknowledged_by` recorded in
`audit_logs`.

---

## 7. HTTP API

### `GET /api/health`

```json
{ "status": "ok", "database": "embedded-postgres", "databaseTime": "...", "checkedAt": "..." }
```

### `POST /api/ingest/gps`

```http
Authorization: Bearer ffi_<device token>
Content-Type: application/json
```

```json
{
  "readings": [
    {
      "recordedAt": "2026-12-08T09:15:00Z",
      "lat": 23.0225,
      "lng": 72.5714,
      "speedKmh": 54,
      "heading": 210,
      "odometerKm": 128450.4,
      "accuracyM": 8
    }
  ]
}
```

Response `200`:

```json
{ "ok": true, "accepted": 1, "duplicates": 0, "rejected": 0, "vehicleId": "uuid" }
```

`accepted` counts stored rows; `duplicates` counts pings already stored
(`vehicle_id, recorded_at`); `rejected` counts invalid coordinates.
Side effects: `distance_delta_km` computed against the previous stored ping, vehicle
`last_lat/lng/last_seen_at` updated, device connectivity marked online,
`device_health_logs` appended.

### `POST /api/ingest/fuel`

```http
Authorization: Bearer ffi_<sensor token>
```

```json
{
  "readings": [
    { "recordedAt": "2026-12-08T09:15:00Z", "fuelLitres": 184.5, "tankPercentage": 61.5, "temperatureC": 29.5, "quality": "good" }
  ]
}
```

Percentage-only readings are converted using the vehicle's tank capacity; if the
capacity is unknown the reading is skipped rather than guessed.

### Errors

| Status | Meaning |
| --- | --- |
| 400 | Body is not JSON, or fails Zod validation (`details[]` explains each field) |
| 401 | Missing/unknown/disabled device token, or the device is not linked to a vehicle |
| 500 | Unexpected server error (logged server-side, generic message returned) |

### Extending to a real vendor

A vendor adapter is a small module that fetches or receives the vendor payload and maps
it onto the payloads above, then calls `ingestGps` / `ingestFuel`. Nothing else changes.
Poll-based providers can be driven by a scheduled route; push-based trackers already
work over HTTP.

---

## 8. Production deployment path

1. Create the Supabase project; apply `supabase/migrations/0001_init.sql` with
   `supabase db push` (or the SQL editor).
2. Set `DATABASE_URL` to the project's Postgres connection string, and `AUTH_SECRET` to a
   long random value.
3. To use Supabase Auth rather than local passwords: set `AUTH_PROVIDER=supabase`,
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The schema already
   references `auth.users`, and RLS is independent of the auth provider because policies
   key off `app.user_id`, which the server sets from the verified session.
4. Deploy the Next.js app (Vercel, Cloudflare Workers with an adapter, or a Node host).
5. Register devices in Settings and point them at the deployed ingestion endpoints.

Because every query is plain Postgres and the schema/migrations are the source of truth,
moving from the embedded local database to Supabase is a connection-string change.

---

## 9. Roadmap

| Phase | Scope | Starting point in this codebase |
| --- | --- | --- |
| 2 | Real GPS adapters, polling scheduler, trip detection from ignition/movement | `lib/services/ingest.ts`, `lib/domain/distance.ts` |
| 3 | Sensor protocol adapters, calibration curves, tank-shape compensation | `fuel_sensors.calibration` (JSONB), `lib/services/ingest.ts` |
| 4 | Tuning thresholds per organisation, notifications (SMS/WhatsApp), report exports | `lib/domain/anomalies.ts`, `notifications` |
| 5 | Pilot with 5–10 instrumented trucks, accuracy benchmark vs dipstick | `device_health_logs`, `anomalies.evidence` |
