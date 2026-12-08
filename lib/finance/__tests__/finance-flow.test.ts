/**
 * Financial scenarios, tested through the real services against a real
 * Postgres (PGlite) with the real migrations and RLS policies.
 *
 * Amounts are paise: 10_000_000 = ₹1,00,000 and 8_000_000 = ₹80,000.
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
import { createContact, searchContacts } from "../contacts";
import { createTruck, searchTrucks } from "../trucks";
import { createShipment, getShipment, updateMilestone } from "../shipments";
import { recordMoneyPaid, recordMoneyReceived, reverseTransaction } from "../payments";
import { contactAccount, dashboardSummary, outstandingPayables, outstandingReceivables } from "../reports";
import { importContactsCsv } from "../csv";

let db: { sql: SqlClient; close: () => Promise<void> };
let sql: SqlClient;

const ids = {
  userA: "11111111-1111-4111-8111-111111111111",
  userB: "22222222-2222-4222-8222-222222222222",
  orgA: "aaaaaaaa-1111-4111-8111-111111111111",
  orgB: "bbbbbbbb-2222-4222-8222-222222222222",
};

const ctxA: AppContext = {
  userId: ids.userA,
  email: "owner-a@example.com",
  orgId: ids.orgA,
  orgName: "Gujarat Freight A",
  role: "owner",
  canWrite: true,
};
const ctxB: AppContext = {
  userId: ids.userB,
  email: "owner-b@example.com",
  orgId: ids.orgB,
  orgName: "Surat Logistics B",
  role: "owner",
  canWrite: true,
};

async function asUser<T>(userId: string, fn: (client: SqlClient) => Promise<T>): Promise<T> {
  await sql.exec("begin");
  try {
    const result = await withUserContextOn(sql, userId, fn);
    await sql.exec("commit");
    return result;
  } catch (error) {
    await sql.exec("rollback");
    throw error;
  }
}

beforeAll(async () => {
  db = await createInMemoryDatabase();
  sql = db.sql;
  useTestDatabase(sql);

  await sql.query(
    `insert into auth.users (id, email) values ($1, 'owner-a@example.com'), ($2, 'owner-b@example.com')`,
    [ids.userA, ids.userB],
  );
  await sql.query(
    `insert into organizations (id, name, created_by) values ($1, 'Gujarat Freight A', $2), ($3, 'Surat Logistics B', $4)`,
    [ids.orgA, ids.userA, ids.orgB, ids.userB],
  );
  await sql.query(
    `insert into organization_members (org_id, user_id, role) values ($1, $2, 'owner'), ($3, $4, 'owner')`,
    [ids.orgA, ids.userA, ids.orgB, ids.userB],
  );

  await registerBroker(ctxA, {
    ownerName: "Ramesh Patel",
    phone: "9876543210",
    email: "ramesh@example.com",
    preferredLanguage: "gu",
  });
  await registerBroker(ctxB, { ownerName: "Suresh Shah", phone: "9822000011" });
});

afterAll(async () => {
  useTestDatabase(null);
  await db.close();
});

let tripCounter = 0;
async function setupTrip() {
  tripCounter += 1;
  const suffix = String(tripCounter).padStart(4, "0");
  const dealer = await createContact(ctxA, {
    name: `Shah Traders ${suffix}`,
    phone: `987600${suffix}`,
    companyName: "Shah Traders Pvt Ltd",
    roles: ["dealer"],
  });
  const owner = await createContact(ctxA, {
    name: `Mahesh Transport ${suffix}`,
    phone: `987610${suffix}`,
    roles: ["truck_owner"],
  });
  const truck = await createTruck(ctxA, {
    registrationNumber: `GJ-01-AB-${suffix}`,
    ownerContactId: owner.id,
    vehicleType: "10 wheeler",
  });
  return { dealer, owner, truck };
}

describe("scenario 1–4: one shipment, initial and remaining payments", () => {
  it("creates a shipment with two independent sides and a correct gross difference", async () => {
    const { dealer, owner, truck } = await setupTrip();
    const shipment = await createShipment(ctxA, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      goodsDescription: "Cotton bales",
      loadingLocation: "Rajkot",
      deliveryLocation: "Surat",
      dealerFreightPaise: 10_000_000,
      truckOwnerFreightPaise: 8_000_000,
    });

    expect(shipment.balance.grossDifferencePaise).toBe(2_000_000);
    expect(shipment.balance.dealerFreightPaise).toBe(10_000_000);
    expect(shipment.balance.truckOwnerFreightPaise).toBe(8_000_000);
    expect(shipment.balance.dealerInitialPaise).toBe(9_000_000);
    expect(shipment.balance.dealerRemainingPaise).toBe(1_000_000);
    expect(shipment.balance.truckOwnerInitialPaise).toBe(7_200_000);
    expect(shipment.balance.truckOwnerRemainingPaise).toBe(800_000);
    expect(shipment.milestones).toHaveLength(4);
    expect(shipment.referenceNumber).toMatch(/^SHP-/);
  });

  it("records initial payments on both sides and shows both outstanding balances", async () => {
    const dealer = await createContact(ctxA, { name: "Dealer Two", phone: "9876500011", roles: ["dealer"] });
    const owner = await createContact(ctxA, { name: "Owner Two", phone: "9876500012", roles: ["truck_owner"] });
    const truck = await createTruck(ctxA, { registrationNumber: "GJ 05 XY 4321", ownerContactId: owner.id });
    const shipment = await createShipment(ctxA, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 10_000_000,
      truckOwnerFreightPaise: 8_000_000,
    });

    await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 9_000_000,
      idempotencyKey: "s2-in-1",
    });
    await recordMoneyPaid(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 7_200_000,
      idempotencyKey: "s2-out-1",
    });

    const detail = await getShipment(ctxA, shipment.id);
    expect(detail.balance.dealerOutstandingPaise).toBe(1_000_000);
    expect(detail.balance.truckOwnerOutstandingPaise).toBe(800_000);
    expect(detail.balance.dealerReceivedPaise).toBe(9_000_000);
    expect(detail.balance.truckOwnerPaidPaise).toBe(7_200_000);
    expect(detail.transactions).toHaveLength(2);
  });

  it("accepts a partial payment and then a final payment that settles the dealer side", async () => {
    const dealer = await createContact(ctxA, { name: "Dealer Three", phone: "9876500021", roles: ["dealer"] });
    const owner = await createContact(ctxA, { name: "Owner Three", phone: "9876500022", roles: ["truck_owner"] });
    const truck = await createTruck(ctxA, { registrationNumber: "GJ 05 XY 9999", ownerContactId: owner.id });
    const shipment = await createShipment(ctxA, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 10_000_000,
      truckOwnerFreightPaise: 8_000_000,
    });

    await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 9_000_000,
      idempotencyKey: "s3-in-1",
    });
    await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 500_000,
      idempotencyKey: "s3-in-2",
    });
    let detail = await getShipment(ctxA, shipment.id);
    expect(detail.balance.dealerOutstandingPaise).toBe(500_000);

    await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 500_000,
      idempotencyKey: "s3-in-3",
    });
    detail = await getShipment(ctxA, shipment.id);
    expect(detail.balance.dealerOutstandingPaise).toBe(0);
    expect(detail.balance.truckOwnerOutstandingPaise).toBe(8_000_000);
  });
});

describe("scenario 5: multiple shipments for the same contacts", () => {
  it("aggregates the contact account without mixing receive and pay", async () => {
    const dealer = await createContact(ctxA, { name: "Aggregate Dealer", phone: "9876500031", roles: ["dealer"] });
    const owner = await createContact(ctxA, { name: "Aggregate Owner", phone: "9876500032", roles: ["truck_owner"] });
    const truck = await createTruck(ctxA, { registrationNumber: "GJ 10 AA 1111", ownerContactId: owner.id });

    const first = await createShipment(ctxA, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 10_000_000,
      truckOwnerFreightPaise: 8_000_000,
    });
    const second = await createShipment(ctxA, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 5_000_000,
      truckOwnerFreightPaise: 4_000_000,
    });

    await recordMoneyReceived(ctxA, { shipmentId: first.id, amountPaise: 10_000_000, idempotencyKey: "agg-1" });
    await recordMoneyPaid(ctxA, { shipmentId: first.id, amountPaise: 8_000_000, idempotencyKey: "agg-2" });
    await recordMoneyReceived(ctxA, { shipmentId: second.id, amountPaise: 2_000_000, idempotencyKey: "agg-3" });

    const account = await contactAccount(ctxA, dealer.id);
    expect(account.shipments).toHaveLength(2);
    expect(account.totals.receivablePaise).toBe(3_000_000);
    expect(account.totals.payablePaise).toBe(0);
    expect(account.totals.dealerReceivedPaise).toBe(12_000_000);

    const ownerAccount = await contactAccount(ctxA, owner.id);
    expect(ownerAccount.totals.payablePaise).toBe(4_000_000);
    expect(ownerAccount.totals.receivablePaise).toBe(0);

    const receivables = await outstandingReceivables(ctxA, { sort: "amount_desc" });
    expect(receivables.some((row) => row.referenceNumber === second.referenceNumber)).toBe(true);
    const payables = await outstandingPayables(ctxA);
    expect(payables.every((row) => row.outstandingPaise > 0)).toBe(true);

    const dashboard = await dashboardSummary(ctxA);
    expect(dashboard.totals.receivablePaise).toBeGreaterThanOrEqual(3_000_000);
    expect(dashboard.totals.payablePaise).toBeGreaterThanOrEqual(4_000_000);
    expect(dashboard.counts.shipments).toBeGreaterThanOrEqual(5);
  });
});

describe("scenario 6: one owner with several trucks", () => {
  it("links each truck to its owner and blocks a duplicate registration", async () => {
    const owner = await createContact(ctxA, { name: "Fleet Owner", phone: "9876500041", roles: ["truck_owner"] });
    const first = await createTruck(ctxA, { registrationNumber: "GJ 03 CD 1001", ownerContactId: owner.id });
    const second = await createTruck(ctxA, { registrationNumber: "GJ 03 CD 1002", ownerContactId: owner.id });

    expect(first.ownerContactId).toBe(owner.id);
    expect(second.ownerContactId).toBe(owner.id);
    expect(second.registrationNormalized).toBe("GJ03CD1002");

    const trucks = await searchTrucks(ctxA, { ownerContactId: owner.id });
    expect(trucks).toHaveLength(2);

    await expect(
      createTruck(ctxA, { registrationNumber: "gj-03-cd-1001", ownerContactId: owner.id }),
    ).rejects.toThrow(/already exists/i);
  });
});

describe("scenario 7: one contact with both roles", () => {
  it("keeps one contact row and adds the second role", async () => {
    const contact = await createContact(ctxA, { name: "Both Roles", phone: "9876500051", roles: ["dealer"] });
    const truck = await createTruck(ctxA, { registrationNumber: "GJ 07 EF 2001", ownerContactId: contact.id });
    expect(truck.ownerContactId).toBe(contact.id);

    const found = await searchContacts(ctxA, { q: "Both Roles" });
    expect(found).toHaveLength(1);
    expect(found[0].id).toBe(contact.id);
    expect([...found[0].roles].sort()).toEqual(["dealer", "truck_owner"]);

    const shipment = await createShipment(ctxA, {
      dealerContactId: contact.id,
      truckOwnerContactId: contact.id,
      truckId: truck.id,
      dealerFreightPaise: 1_000_000,
      truckOwnerFreightPaise: 900_000,
    });
    expect(shipment.dealerContactId).toBe(contact.id);
    expect(shipment.truckOwnerContactId).toBe(contact.id);
    expect((await searchContacts(ctxA, { q: "Both Roles" })).length).toBe(1);
  });
});

describe("scenario 8: business data isolation", () => {
  it("never shows one broker the other broker's contacts, shipments or payments", async () => {
    const dealer = await createContact(ctxA, { name: "Private Dealer", phone: "9876500061", roles: ["dealer"] });
    const owner = await createContact(ctxA, { name: "Private Owner", phone: "9876500062", roles: ["truck_owner"] });
    const truck = await createTruck(ctxA, { registrationNumber: "GJ 11 GH 3001", ownerContactId: owner.id });
    const shipment = await createShipment(ctxA, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 2_000_000,
      truckOwnerFreightPaise: 1_500_000,
    });
    await recordMoneyReceived(ctxA, { shipmentId: shipment.id, amountPaise: 500_000, idempotencyKey: "iso-1" });

    expect(await searchContacts(ctxB, { q: "Private" })).toHaveLength(0);
    expect(await searchTrucks(ctxB, { q: "GJ11" })).toHaveLength(0);
    await expect(getShipment(ctxB, shipment.id)).rejects.toThrow(/not found/i);
    await expect(
      recordMoneyReceived(ctxB, { shipmentId: shipment.id, amountPaise: 1_000, idempotencyKey: "iso-b" }),
    ).rejects.toThrow(/not found/i);

    const raw = await asUser(ids.userB, async (client) =>
      (
        await client.query<{ n: string }>(
          "select (select count(*) from shipments) + (select count(*) from transactions) + (select count(*) from contacts) as n",
        )
      ).rows[0].n,
    );
    expect(Number(raw)).toBe(0);
  });
});

describe("financial integrity", () => {
  it("rejects a payment above the agreed amount", async () => {
    const { dealer, owner, truck } = await setupTrip();
    const shipment = await createShipment(ctxA, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 1_000_000,
      truckOwnerFreightPaise: 800_000,
    });

    await expect(
      recordMoneyReceived(ctxA, { shipmentId: shipment.id, amountPaise: 1_000_001, idempotencyKey: "over-1" }),
    ).rejects.toThrow(/exceeds the agreed amount/i);

    await recordMoneyReceived(ctxA, { shipmentId: shipment.id, amountPaise: 1_000_000, idempotencyKey: "over-2" });
    await expect(
      recordMoneyReceived(ctxA, { shipmentId: shipment.id, amountPaise: 1, idempotencyKey: "over-3" }),
    ).rejects.toThrow(/exceeds the agreed amount/i);
  });

  it("returns the original payment for a repeated idempotency key", async () => {
    const { dealer, owner, truck } = await setupTrip();
    const shipment = await createShipment(ctxA, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 1_000_000,
      truckOwnerFreightPaise: 800_000,
    });

    const first = await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 200_000,
      idempotencyKey: "double-tap-1",
    });
    const second = await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 200_000,
      idempotencyKey: "double-tap-1",
    });

    expect(second.duplicate).toBe(true);
    expect(second.transaction.id).toBe(first.transaction.id);
    const detail = await getShipment(ctxA, shipment.id);
    expect(detail.balance.dealerReceivedPaise).toBe(200_000);
  });

  it("excludes a reversed payment from the balance and keeps the history", async () => {
    const { dealer, owner, truck } = await setupTrip();
    const shipment = await createShipment(ctxA, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 1_000_000,
      truckOwnerFreightPaise: 800_000,
    });
    const entry = await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 1_000_000,
      idempotencyKey: "rev-1",
    });
    const reversal = await reverseTransaction(ctxA, entry.transaction.id, { reason: "Wrong dealer" });

    const detail = await getShipment(ctxA, shipment.id);
    expect(detail.balance.dealerReceivedPaise).toBe(0);
    expect(detail.balance.dealerOutstandingPaise).toBe(1_000_000);
    expect(detail.transactions).toHaveLength(2);
    const original = detail.transactions.find((t) => t.id === entry.transaction.id);
    expect(original?.isReversed).toBe(true);
    expect(reversal.transaction.kind).toBe("reversal");

    await expect(reverseTransaction(ctxA, entry.transaction.id, { reason: "Again" })).rejects.toThrow(
      /already been reversed/i,
    );
  });

  it("blocks direct UPDATE and DELETE of a transaction", async () => {
    const { dealer, owner, truck } = await setupTrip();
    const shipment = await createShipment(ctxA, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 1_000_000,
      truckOwnerFreightPaise: 800_000,
    });
    const entry = await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 100_000,
      idempotencyKey: "immutable-1",
    });

    await expect(
      sql.query("update transactions set amount_paise = 1 where id = $1", [entry.transaction.id]),
    ).rejects.toThrow(/cannot be changed or deleted/i);
    await expect(
      sql.query("delete from transactions where id = $1", [entry.transaction.id]),
    ).rejects.toThrow(/cannot be changed or deleted/i);
  });

  it("writes audit log entries for financial changes", async () => {
    const actions = await sql.query<{ action: string }>(
      `select action from audit_logs where org_id = $1`,
      [ids.orgA],
    );
    const names = actions.rows.map((row) => row.action);
    expect(names).toContain("shipment.created");
    expect(names).toContain("transaction.recorded");
    expect(names).toContain("transaction.reversed");
  });

  it("lets a milestone name and status be changed without touching the agreed freight", async () => {
    const { dealer, owner, truck } = await setupTrip();
    const shipment = await createShipment(ctxA, {
      dealerContactId: dealer.id,
      truckOwnerContactId: owner.id,
      truckId: truck.id,
      dealerFreightPaise: 2_000_000,
      truckOwnerFreightPaise: 1_500_000,
    });
    const finalMilestone = shipment.milestones.find((m) => m.sequence === 2);
    expect(finalMilestone).toBeDefined();

    const updated = await updateMilestone(ctxA, finalMilestone!.id, {
      name: "After unloading receipt",
      status: "due",
      dueDate: "2026-12-20",
    });
    expect(updated.name).toBe("After unloading receipt");
    expect(updated.status).toBe("due");

    const detail = await getShipment(ctxA, shipment.id);
    expect(detail.balance.dealerFreightPaise).toBe(2_000_000);
  });
});

describe("csv import", () => {
  it("validates rows and detects duplicates before writing", async () => {
    const csv = [
      "name,phone,company,address,roles",
      "CSV Dealer,9876500071,CSV Traders,Rajkot,dealer",
      "CSV Owner,9876500072,,,truck_owner",
      "Broken Row,,,,",
      "CSV Dealer Again,9876500071,,,dealer",
    ].join("\n");

    const preview = await importContactsCsv(ctxA, csv, { dryRun: true });
    expect(preview.created).toBe(2);
    expect(preview.invalid).toBe(1);
    expect(preview.duplicates).toBe(1);

    const commits = await importContactsCsv(ctxA, csv, { dryRun: false });
    expect(commits.created).toBe(2);

    const again = await importContactsCsv(ctxA, csv, { dryRun: false });
    expect(again.created).toBe(0);
    expect(again.duplicates).toBeGreaterThanOrEqual(2);
    expect((await searchContacts(ctxA, { q: "CSV Dealer" })).length).toBeGreaterThanOrEqual(1);
  });
});
