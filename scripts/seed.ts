/**
 * Seeds a demo fleet so the product can be evaluated with realistic data.
 *
 *   npm run seed
 *
 * Demo login: demo@fleetfuel.local / password123 (override with SEED_PASSWORD).
 * All generated telemetry is tagged "simulated" — the UI shows that label
 * everywhere it appears.
 */

import { randomUUID } from "node:crypto";
import { systemSql, withSystemTransaction } from "@/lib/db/connection";
import { hashPassword } from "@/lib/auth/password";
import type { AppContext } from "@/lib/auth/context";
import { simulateVehicle, type SimulationScenario } from "@/lib/services/simulation";
import { recomputeIntelligence } from "@/lib/services/intelligence";
import { createGpsDevice } from "@/lib/services/devices";

const DEMO_EMAIL = "demo@fleetfuel.local";
const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? "password123";
const ORG_NAME = "Patel Roadlines";

const DRIVERS = [
  { name: "Ramesh Patel", contact: "+91 98250 11223", license: "GJ0120110001234" },
  { name: "Suresh Chauhan", contact: "+91 98795 44556", license: "GJ0520130005678" },
  { name: "Imran Shaikh", contact: "+91 99043 77889", license: "GJ0620150009012" },
  { name: "Bhavesh Solanki", contact: "+91 94263 33445", license: "GJ1820170003456" },
];

const VEHICLES = [
  {
    registration: "GJ-01-BT-4521",
    manufacturer: "Tata",
    model: "LPT 1613",
    year: 2013,
    tank: 300,
    mileage: 4.2,
    scenario: "honest" as SimulationScenario,
    gps: true,
  },
  {
    registration: "GJ-05-CT-7734",
    manufacturer: "Ashok Leyland",
    model: "3518 T",
    year: 2011,
    tank: 300,
    mileage: 3.8,
    scenario: "fuel_theft" as SimulationScenario,
    gps: true,
  },
  {
    registration: "GJ-18-AT-9902",
    manufacturer: "BharatBenz",
    model: "1617R",
    year: 2017,
    tank: 215,
    mileage: 4.6,
    scenario: "refuel_mismatch" as SimulationScenario,
    gps: true,
  },
  {
    registration: "GJ-06-DT-1287",
    manufacturer: "Eicher",
    model: "Pro 3015",
    year: 2010,
    tank: 250,
    mileage: 4.0,
    scenario: "gps_outage" as SimulationScenario,
    gps: true,
  },
  {
    registration: "GJ-27-XT-5560",
    manufacturer: "Tata",
    model: "LPT 2518",
    year: 2009,
    tank: 400,
    mileage: 3.5,
    scenario: "honest" as SimulationScenario,
    gps: false,
  },
];

async function main() {
  console.log("[seed] preparing database…");
  const existing = await withSystemTransaction(async (sql) => {
    const result = await sql.query<{ id: string }>("select id from auth.users where email = $1", [DEMO_EMAIL]);
    return result.rows[0]?.id ?? null;
  });

  if (existing) {
    console.log(`[seed] demo account already exists (${DEMO_EMAIL}). Nothing to do.`);
    console.log("[seed] To rebuild from scratch: npm run db:reset");
    return;
  }

  const userId = randomUUID();
  const orgId = randomUUID();
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  const driverIds = await withSystemTransaction(async (sql) => {
    await sql.query(`insert into auth.users (id, email) values ($1,$2)`, [userId, DEMO_EMAIL]);
    await sql.query(`insert into auth.local_credentials (user_id, password_hash) values ($1,$2)`, [
      userId,
      passwordHash,
    ]);
    await sql.query(
      `insert into profiles (id, full_name, phone, email) values ($1,'Demo Owner','+91 98250 00000',$2)`,
      [userId, DEMO_EMAIL],
    );
    await sql.query(
      `insert into organizations (id, name, legal_name, gstin, city, state, contact_phone, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        orgId,
        ORG_NAME,
        "Patel Roadlines Pvt Ltd",
        "24AABCP1234C1ZX",
        "Ahmedabad",
        "Gujarat",
        "+91 79 4000 1234",
        userId,
      ],
    );
    await sql.query(
      `insert into organization_members (org_id, user_id, role) values ($1,$2,'owner')`,
      [orgId, userId],
    );

    const ids: string[] = [];
    for (const driver of DRIVERS) {
      const inserted = await sql.query<{ id: string }>(
        `insert into drivers (org_id, name, contact_number, license_number)
         values ($1,$2,$3,$4) returning id`,
        [orgId, driver.name, driver.contact, driver.license],
      );
      ids.push(inserted.rows[0].id);
    }
    return ids;
  });

  const ctx: AppContext = {
    userId,
    email: DEMO_EMAIL,
    orgId,
    orgName: ORG_NAME,
    role: "owner",
    canWrite: true,
  };

  console.log("[seed] creating vehicles…");
  const vehicleIds = await withSystemTransaction(async (sql) => {
    const ids: string[] = [];
    for (let index = 0; index < VEHICLES.length; index += 1) {
      const vehicle = VEHICLES[index];
      const id = randomUUID();
      await sql.query(
        `insert into vehicles (id, org_id, registration_number, manufacturer, model, manufacturing_year,
           category, fuel_type, tank_capacity_litres, expected_mileage_kmpl, assigned_driver_id, status)
         values ($1,$2,$3,$4,$5,$6,'hcv','diesel',$7,$8,$9,'active')`,
        [
          id,
          orgId,
          vehicle.registration,
          vehicle.manufacturer,
          vehicle.model,
          vehicle.year,
          vehicle.tank,
          vehicle.mileage,
          driverIds[index % driverIds.length] ?? null,
        ],
      );
      ids.push(id);
    }
    return ids;
  });

  console.log("[seed] registering GPS devices…");
  for (let index = 0; index < VEHICLES.length; index += 1) {
    if (!VEHICLES[index].gps) continue;
    await createGpsDevice(ctx, {
      vehicleId: vehicleIds[index],
      provider: index % 2 === 0 ? "Teltonika" : "Concox",
      externalId: `86812030${String(100000 + index)}`,
      deviceModel: index % 2 === 0 ? "FMB920" : "GT06N",
    });
  }

  console.log("[seed] generating 10 days of simulated telemetry per vehicle…");
  for (let index = 0; index < vehicleIds.length; index += 1) {
    const vehicle = VEHICLES[index];
    const result = await simulateVehicle(ctx, vehicleIds[index], {
      days: 10,
      scenario: vehicle.scenario,
    });
    console.log(
      `  · ${vehicle.registration}: ${result.trips} trips, ${result.gpsReadings} GPS pings, ${result.fuelReadings} fuel readings, ${result.refuels} refuels (${vehicle.scenario})`,
    );
  }

  console.log("[seed] computing fuel intelligence and running detection…");
  const summary = await recomputeIntelligence(ctx, { days: 30 });
  console.log(
    `[seed] ${summary.periods} period records computed, ${summary.anomalies} anomalies raised across ${summary.vehicles} vehicles.`,
  );

  const counts = await (await systemSql()).query<{
    anomalies: number;
    refuels: number;
    readings: number;
  }>(
    `select
       (select count(*)::int from anomalies where org_id = $1) as anomalies,
       (select count(*)::int from refuelling_events where org_id = $1) as refuels,
       (select count(*)::int from fuel_readings where org_id = $1) as readings`,
    [orgId],
  );

  console.log("[seed] done:", counts.rows[0]);
  console.log("");
  console.log("  Sign in with:");
  console.log(`    email    ${DEMO_EMAIL}`);
  console.log(`    password ${DEMO_PASSWORD}`);
  console.log("");
}

main().catch((error) => {
  console.error("[seed] failed:", error);
  process.exit(1);
});
