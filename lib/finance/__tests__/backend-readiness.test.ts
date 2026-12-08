/**
 * Backend-readiness guards (migration 0006).
 *
 * 1. A truck's owner cannot change while a shipment references the truck.
 * 2. Milestone amounts on one side cannot add up to more than the agreed
 *    freight, and a rejected change leaves the earlier amounts untouched.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createInMemoryDatabase,
  useTestDatabase,
  withUserContextOn,
  type SqlClient,
} from "@/lib/db/connection";
import type { AppContext } from "@/lib/auth/context";
import { registerBroker } from "../brokers";
import { createContact } from "../contacts";
import { createTruck, updateTruck } from "../trucks";
import { createShipment, getShipment, updateMilestone } from "../shipments";

let db: { sql: SqlClient; close: () => Promise<void> };
let sql: SqlClient;

const ids = {
  user: "11111111-1111-4111-8111-111111111111",
  org: "aaaaaaaa-1111-4111-8111-111111111111",
};

const ctx: AppContext = {
  userId: ids.user,
  email: "owner@example.com",
  orgId: ids.org,
  orgName: "Readiness Freight",
  role: "owner",
  canWrite: true,
};

let counter = 0;

async function newParties() {
  counter += 1;
  const suffix = String(counter).padStart(4, "0");
  const dealer = await createContact(ctx, {
    name: `Dealer ${suffix}`,
    phone: `960000${suffix}`,
    roles: ["dealer"],
  });
  const owner = await createContact(ctx, {
    name: `Owner ${suffix}`,
    phone: `961111${suffix}`,
    roles: ["truck_owner"],
  });
  const otherOwner = await createContact(ctx, {
    name: `Other owner ${suffix}`,
    phone: `962222${suffix}`,
    roles: ["truck_owner"],
  });
  const truck = await createTruck(ctx, {
    registrationNumber: `GJ 06 BR ${suffix}`,
    ownerContactId: owner.id,
  });
  return { dealer, owner, otherOwner, truck };
}

beforeAll(async () => {
  db = await createInMemoryDatabase();
  sql = db.sql;
  useTestDatabase(sql);

  await sql.query(`insert into auth.users (id, email) values ($1, 'owner@example.com')`, [ids.user]);
  await sql.query(`insert into organizations (id, name, created_by) values ($1, 'Readiness Freight', $2)`, [
    ids.org,
    ids.user,
  ]);
  await sql.query(
    `insert into organization_members (org_id, user_id, role) values ($1, $2, 'owner')`,
    [ids.org, ids.user],
  );
  await registerBroker(ctx, { ownerName: "Ramesh Patel", phone: "9876543210" });
});

afterAll(async () => {
  useTestDatabase(null);
  await db.close();
});

describe("truck owner change protection", () => {
  it("refuses to move a truck to another owner while a shipment uses it", async () => {
    const { dealer, owner, otherOwner, truck } = await newParties();
    await createShipment(ctx, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 5_000_000,
      truckOwnerFreightPaise: 4_000_000,
    });

    await expect(updateTruck(ctx, truck.id, { ownerContactId: otherOwner.id })).rejects.toThrow(
      /used by a shipment/i,
    );
  });

  it("enforces the rule in the database even when the service is skipped", async () => {
    const { dealer, owner, otherOwner, truck } = await newParties();
    await createShipment(ctx, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 5_000_000,
      truckOwnerFreightPaise: 4_000_000,
    });

    await expect(
      withUserContextOn(sql, ids.user, () =>
        sql.query(`update trucks set owner_contact_id = $1 where id = $2`, [
          otherOwner.id,
          truck.id,
        ]),
      ),
    ).rejects.toThrow(/used by a shipment/i);
  });

  it("still allows an owner change for a truck with no shipments", async () => {
    const { otherOwner, truck } = await newParties();
    const updated = await updateTruck(ctx, truck.id, { ownerContactId: otherOwner.id });
    expect(updated.ownerContactId).toBe(otherOwner.id);
  });
});

describe("milestone totals against the agreed freight", () => {
  it("refuses a milestone amount that pushes the side above the agreed freight", async () => {
    const { dealer, owner, truck } = await newParties();
    const shipment = await createShipment(ctx, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 10_000_000,
      truckOwnerFreightPaise: 8_000_000,
    });
    const first = shipment.milestones.find((m) => m.side === "dealer_receivable");

    await expect(
      updateMilestone(ctx, first!.id, { amountPaise: 10_000_000 }),
    ).rejects.toThrow(/more than the agreed freight/i);

    const reloaded = await getShipment(ctx, shipment.id);
    const unchanged = reloaded.milestones.find((m) => m.id === first!.id);
    expect(unchanged?.amountPaise).toBe(first!.amountPaise);
  });

  it("allows a few paise of duplicate rounding without breaking history", async () => {
    const { dealer, owner, truck } = await newParties();
    const shipment = await createShipment(ctx, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 999_999,
      truckOwnerFreightPaise: 800_000,
    });
    const dealerSide = shipment.milestones.filter((m) => m.side === "dealer_receivable");
    expect(dealerSide.reduce((sum, m) => sum + m.amountPaise, 0)).toBe(999_999);
  });
});
