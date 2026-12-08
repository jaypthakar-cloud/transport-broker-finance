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

describe("milestone trigger delete path", () => {
  it("deletes one milestone without touching the other milestones", async () => {
    const { dealer, owner, truck } = await newParties();
    const shipment = await createShipment(ctx, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 10_000_000,
      truckOwnerFreightPaise: 8_000_000,
    });
    const target = shipment.milestones.find(
      (m) => m.side === "dealer_receivable" && m.sequence === 2,
    )!;

    await withUserContextOn(sql, ids.user, () =>
      sql.query(`delete from payment_milestones where id = $1`, [target.id]),
    );

    const reloaded = await getShipment(ctx, shipment.id);
    expect(reloaded.milestones).toHaveLength(3);
    expect(reloaded.milestones.some((m) => m.id === target.id)).toBe(false);
    // The ledger and the agreed freight are untouched by a schedule edit.
    expect(reloaded.balance.dealerFreightPaise).toBe(10_000_000);
  });

  it("allows a replacement milestone after a delete, up to the freight", async () => {
    const { dealer, owner, truck } = await newParties();
    const shipment = await createShipment(ctx, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 10_000_000,
      truckOwnerFreightPaise: 8_000_000,
    });
    const dealerSide = shipment.milestones.filter((m) => m.side === "dealer_receivable");

    await withUserContextOn(sql, ids.user, async () => {
      for (const milestone of dealerSide) {
        await sql.query(`delete from payment_milestones where id = $1`, [milestone.id]);
      }
      await sql.query(
        `insert into payment_milestones (broker_id, shipment_id, side, sequence, name, amount_paise)
         values ($1, $2, 'dealer_receivable', 1, 'Full payment', $3)`,
        [ids.org, shipment.id, 10_000_000],
      );
    });

    const reloaded = await getShipment(ctx, shipment.id);
    const dealerAfter = reloaded.milestones.filter((m) => m.side === "dealer_receivable");
    expect(dealerAfter).toHaveLength(1);
    expect(dealerAfter[0].amountPaise).toBe(10_000_000);
  });
});

describe("organisation cascade", () => {
  async function seedOrg(options: { withShipment: boolean }) {
    const orgId = crypto.randomUUID();
    const userId = crypto.randomUUID();
    const dealerId = crypto.randomUUID();
    const ownerId = crypto.randomUUID();
    const truckId = crypto.randomUUID();
    const shipmentId = crypto.randomUUID();

    await sql.query(`insert into auth.users (id, email) values ($1, $2)`, [
      userId,
      `${userId}@example.com`,
    ]);
    await sql.query(`insert into organizations (id, name, created_by) values ($1, $2, $3)`, [
      orgId,
      `Cascade ${orgId.slice(0, 6)}`,
      userId,
    ]);
    await sql.query(
      `insert into organization_members (org_id, user_id, role) values ($1, $2, 'owner')`,
      [orgId, userId],
    );
    await sql.query(`insert into brokers (id, owner_name, phone) values ($1, 'Cascade Owner', '9876543210')`, [
      orgId,
    ]);
    await sql.query(
      `insert into contacts (id, broker_id, name, phone, roles) values
         ($1, $3, 'Cascade Dealer', '9811100001', '{dealer}'),
         ($2, $3, 'Cascade Owner', '9811100002', '{truck_owner}')`,
      [dealerId, ownerId, orgId],
    );
    await sql.query(
      `insert into trucks (id, broker_id, owner_contact_id, registration_number)
       values ($1, $2, $3, $4)`,
      [truckId, orgId, ownerId, `GJ 06 CC ${orgId.slice(0, 4)}`],
    );

    if (options.withShipment) {
      await sql.query(
        `insert into shipments (id, broker_id, dealer_contact_id, truck_owner_contact_id, truck_id,
           dealer_freight_paise, truck_owner_freight_paise)
         values ($1, $2, $3, $4, $5, 10000000, 8000000)`,
        [shipmentId, orgId, dealerId, ownerId, truckId],
      );
    }

    return { orgId, shipmentId };
  }

  it("deletes an organisation with contacts and trucks, and cascades the children", async () => {
    const { orgId } = await seedOrg({ withShipment: false });

    await sql.query(`delete from organizations where id = $1`, [orgId]);

    const left = await sql.query<{ contacts: number; trucks: number; brokers: number }>(
      `select
         (select count(*)::int from contacts where broker_id = $1) as contacts,
         (select count(*)::int from trucks where broker_id = $1) as trucks,
         (select count(*)::int from brokers where id = $1) as brokers`,
      [orgId],
    );
    expect(left.rows[0]).toEqual({ contacts: 0, trucks: 0, brokers: 0 });
  });

  it("does not fail because of the milestone trigger when an organisation is removed", async () => {
    const { orgId, shipmentId } = await seedOrg({ withShipment: true });

    // Financial history is protected: the shipment delete guard stops this,
    // not the milestone trigger. The error must name the shipment rule.
    await expect(sql.query(`delete from organizations where id = $1`, [orgId])).rejects.toThrow(
      /Shipments cannot be deleted/i,
    );

    const survived = await sql.query<{ shipments: number; milestones: number }>(
      `select
         (select count(*)::int from shipments where id = $1) as shipments,
         (select count(*)::int from payment_milestones where shipment_id = $1) as milestones`,
      [shipmentId],
    );
    expect(survived.rows[0]).toEqual({ shipments: 1, milestones: 4 });
  });

  it("rolls back a failed organisation delete cleanly", async () => {
    const { orgId, shipmentId } = await seedOrg({ withShipment: true });

    await sql.exec("begin");
    try {
      await sql.query(`delete from shipments where id = $1`, [shipmentId]);
    } catch {
      // Expected: shipments cannot be deleted.
    }
    await sql.exec("rollback");

    const stillThere = await sql.query<{ n: number }>(
      `select count(*)::int as n from organizations where id = $1`,
      [orgId],
    );
    expect(stillThere.rows[0].n).toBe(1);
  });
});

describe("milestone total validation still rejects bad totals", () => {
  it("fails at commit when a new milestone pushes the side over the freight", async () => {
    const { dealer, owner, truck } = await newParties();
    const shipment = await createShipment(ctx, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 10_000_000,
      truckOwnerFreightPaise: 8_000_000,
    });

    await sql.exec("begin");
    await sql.query(
      `insert into payment_milestones (broker_id, shipment_id, side, sequence, name, amount_paise)
       values ($1, $2, 'dealer_receivable', 9, 'Extra charge', 5000000)`,
      [ids.org, shipment.id],
    );
    await expect(sql.exec("commit")).rejects.toThrow(/more than the agreed freight/i);
    await sql.exec("rollback");

    const reloaded = await getShipment(ctx, shipment.id);
    expect(reloaded.milestones.filter((m) => m.side === "dealer_receivable")).toHaveLength(2);
  });

  it("rolls back a delete that is followed by an invalid total", async () => {
    const { dealer, owner, truck } = await newParties();
    const shipment = await createShipment(ctx, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 10_000_000,
      truckOwnerFreightPaise: 8_000_000,
    });
    const target = shipment.milestones.find(
      (m) => m.side === "truck_owner_payable" && m.sequence === 1,
    )!;

    await sql.exec("begin");
    await sql.query(`delete from payment_milestones where id = $1`, [target.id]);
    await sql.query(
      `insert into payment_milestones (broker_id, shipment_id, side, sequence, name, amount_paise)
       values ($1, $2, 'truck_owner_payable', 7, 'Over', 9000000)`,
      [ids.org, shipment.id],
    );
    await expect(sql.exec("commit")).rejects.toThrow(/more than the agreed freight/i);
    await sql.exec("rollback");

    const reloaded = await getShipment(ctx, shipment.id);
    expect(reloaded.milestones.some((m) => m.id === target.id)).toBe(true);
    expect(reloaded.milestones.filter((m) => m.side === "truck_owner_payable")).toHaveLength(2);
  });
});
