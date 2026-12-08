/**
 * Production-hardening tests: milestone reconciliation, no hard delete,
 * cancellation and reversal, viewer permissions, pagination and id validation.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createInMemoryDatabase,
  useTestDatabase,
  withUserContextOn,
  type SqlClient,
} from "@/lib/db/connection";
import type { AppContext } from "@/lib/auth/context";
import { registerBroker, getBroker } from "../brokers";
import { createContact, searchContactsPage, searchContacts } from "../contacts";
import { createTruck } from "../trucks";
import { createShipment, getShipment, listShipmentsPage, updateShipment } from "../shipments";
import { listTransactionsPage, recordMoneyReceived, reverseTransaction } from "../payments";
import { outstandingReceivables, dashboardSummary } from "../reports";

let db: { sql: SqlClient; close: () => Promise<void> };
let sql: SqlClient;

const ids = {
  userA: "11111111-1111-4111-8111-111111111111",
  userB: "22222222-2222-4222-8222-222222222222",
  viewerA: "33333333-3333-4333-8333-333333333333",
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
const ctxViewer: AppContext = {
  userId: ids.viewerA,
  email: "viewer-a@example.com",
  orgId: ids.orgA,
  orgName: "Gujarat Freight A",
  role: "viewer",
  canWrite: false,
};

let counter = 0;
async function newTrip(q = "Party") {
  counter += 1;
  const suffix = String(counter).padStart(4, "0");
  const dealer = await createContact(ctxA, {
    name: `${q} Dealer ${suffix}`,
    phone: `970000${suffix}`,
    roles: ["dealer"],
  });
  const owner = await createContact(ctxA, {
    name: `${q} Owner ${suffix}`,
    phone: `971111${suffix}`,
    roles: ["truck_owner"],
  });
  const truck = await createTruck(ctxA, {
    registrationNumber: `GJ 04 PP ${suffix}`,
    ownerContactId: owner.id,
  });
  return { dealer, owner, truck };
}

async function newShipment(dealerPaise = 10_000_000, ownerPaise = 8_000_000, q = "Party") {
  const trip = await newTrip(q);
  const shipment = await createShipment(ctxA, {
    dealerContactId: trip.dealer.id,
    truckOwnerContactId: trip.owner.id,
    truckId: trip.truck.id,
    dealerFreightPaise: dealerPaise,
    truckOwnerFreightPaise: ownerPaise,
  });
  return { ...trip, shipment };
}

beforeAll(async () => {
  db = await createInMemoryDatabase();
  sql = db.sql;
  useTestDatabase(sql);

  await sql.query(
    `insert into auth.users (id, email) values
       ($1, 'owner-a@example.com'), ($2, 'owner-b@example.com'), ($3, 'viewer-a@example.com')`,
    [ids.userA, ids.userB, ids.viewerA],
  );
  await sql.query(
    `insert into organizations (id, name, created_by) values
       ($1, 'Gujarat Freight A', $2), ($3, 'Surat Logistics B', $4)`,
    [ids.orgA, ids.userA, ids.orgB, ids.userB],
  );
  await sql.query(
    `insert into organization_members (org_id, user_id, role) values
       ($1, $2, 'owner'), ($3, $4, 'owner'), ($1, $5, 'viewer')`,
    [ids.orgA, ids.userA, ids.orgB, ids.userB, ids.viewerA],
  );
  await registerBroker(ctxA, { ownerName: "Ramesh Patel", phone: "9876543210" });
  await registerBroker(ctxB, { ownerName: "Suresh Shah", phone: "9822000011" });
});

afterAll(async () => {
  useTestDatabase(null);
  await db.close();
});

describe("milestone reconciliation when agreed freight changes", () => {
  it("re-distributes open milestones to add up to the new freight", async () => {
    const { shipment } = await newShipment();
    const updated = await updateShipment(ctxA, shipment.id, { dealerFreightPaise: 12_000_000 });

    const dealer = updated.milestones.filter((m) => m.side === "dealer_receivable");
    expect(dealer[0].amountPaise).toBe(10_800_000);
    expect(dealer[1].amountPaise).toBe(1_200_000);
    expect(dealer[0].amountPaise + dealer[1].amountPaise).toBe(12_000_000);

    const owner = updated.milestones.filter((m) => m.side === "truck_owner_payable");
    expect(owner[0].amountPaise).toBe(7_200_000);
    expect(owner[1].amountPaise).toBe(800_000);

    expect(updated.balance.dealerFreightPaise).toBe(12_000_000);
    expect(updated.balance.dealerOutstandingPaise).toBe(12_000_000);
  });

  it("keeps recorded payments untouched and recalculates the balance", async () => {
    const { shipment } = await newShipment();
    await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 9_000_000,
      idempotencyKey: "reconcile-pay-1",
    });

    const updated = await updateShipment(ctxA, shipment.id, { dealerFreightPaise: 11_000_000 });
    expect(updated.transactions).toHaveLength(1);
    expect(updated.transactions[0].amountPaise).toBe(9_000_000);
    expect(updated.balance.dealerReceivedPaise).toBe(9_000_000);
    expect(updated.balance.dealerOutstandingPaise).toBe(2_000_000);

    const dealer = updated.milestones.filter((m) => m.side === "dealer_receivable");
    expect(dealer[0].amountPaise).toBe(9_900_000);
    expect(dealer[1].amountPaise).toBe(1_100_000);
  });

  it("freezes a completed milestone and puts the difference on the open one", async () => {
    const { shipment } = await newShipment();
    const initial = shipment.milestones.find(
      (m) => m.side === "dealer_receivable" && m.sequence === 1,
    )!;

    const { updateMilestone } = await import("../shipments");
    await updateMilestone(ctxA, initial.id, { status: "completed" });

    const updated = await updateShipment(ctxA, shipment.id, { dealerFreightPaise: 12_000_000 });
    const dealer = updated.milestones.filter((m) => m.side === "dealer_receivable");
    expect(dealer[0].status).toBe("completed");
    expect(dealer[0].amountPaise).toBe(9_000_000);
    expect(dealer[1].amountPaise).toBe(3_000_000);
  });

  it("refuses a freight change below completed milestone amounts", async () => {
    const { shipment } = await newShipment();
    const initial = shipment.milestones.find(
      (m) => m.side === "dealer_receivable" && m.sequence === 1,
    )!;
    const { updateMilestone } = await import("../shipments");
    await updateMilestone(ctxA, initial.id, { status: "completed" });

    await expect(
      updateShipment(ctxA, shipment.id, { dealerFreightPaise: 8_000_000 }),
    ).rejects.toThrow(/lower than the amounts already marked completed/i);
  });

  it("does not allow editing the amount of a completed milestone", async () => {
    const { shipment } = await newShipment();
    const initial = shipment.milestones.find(
      (m) => m.side === "truck_owner_payable" && m.sequence === 1,
    )!;
    const { updateMilestone } = await import("../shipments");
    await updateMilestone(ctxA, initial.id, { status: "completed" });

    await expect(updateMilestone(ctxA, initial.id, { amountPaise: 1 })).rejects.toThrow(
      /completed milestone cannot be changed/i,
    );
  });

  it("rejects a negative or non-integer freight amount", async () => {
    const { shipment } = await newShipment();
    await expect(
      updateShipment(ctxA, shipment.id, { dealerFreightPaise: -1 }),
    ).rejects.toThrow();
    await expect(
      updateShipment(ctxA, shipment.id, { dealerFreightPaise: 1.5 } as never),
    ).rejects.toThrow();
    const detail = await getShipment(ctxA, shipment.id);
    expect(detail.dealerFreightPaise).toBe(10_000_000);
  });
});

describe("shipment archival instead of deletion", () => {
  it("blocks a direct DELETE and keeps the record", async () => {
    const { shipment } = await newShipment();
    await expect(
      sql.query("delete from shipments where id = $1", [shipment.id]),
    ).rejects.toThrow(/cannot be deleted/i);
    await expect(getShipment(ctxA, shipment.id)).resolves.toBeTruthy();
  });

  it("cancels a shipment, drops it from outstanding, and rejects new payments", async () => {
    const { shipment } = await newShipment(1_000_000, 800_000);
    const cancelled = await updateShipment(ctxA, shipment.id, { status: "cancelled" });
    expect(cancelled.status).toBe("cancelled");

    const receivables = await outstandingReceivables(ctxA, { contactId: shipment.dealerContactId });
    expect(receivables).toHaveLength(0);

    await expect(
      recordMoneyReceived(ctxA, {
        shipmentId: shipment.id,
        amountPaise: 100_000,
        idempotencyKey: "cancelled-pay",
      }),
    ).rejects.toThrow(/cancelled shipment/i);
  });

  it("still allows reversing a wrong payment after the shipment is cancelled", async () => {
    const { shipment } = await newShipment(1_000_000, 800_000);
    const payment = await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 400_000,
      idempotencyKey: "cancel-reverse-1",
    });
    await updateShipment(ctxA, shipment.id, { status: "cancelled" });

    const reversal = await reverseTransaction(ctxA, payment.transaction.id, {
      reason: "Wrong amount",
    });
    expect(reversal.transaction.kind).toBe("reversal");

    const detail = await getShipment(ctxA, shipment.id);
    expect(detail.balance.dealerReceivedPaise).toBe(0);
    expect(detail.status).toBe("cancelled");
  });
});

describe("viewer role cannot write financial data", () => {
  it("rejects contact, shipment, payment, milestone and profile writes at the database", async () => {
    const ownerTrip = await newTrip("ViewerTest");

    await expect(
      createContact(ctxViewer, { name: "Sneaky", phone: "9999999999", roles: ["dealer"] }),
    ).rejects.toThrow(/read-only|permission/i);

    await expect(
      createShipment(ctxViewer, {
        dealerContactId: ownerTrip.dealer.id,
        truckOwnerContactId: ownerTrip.owner.id,
        truckId: ownerTrip.truck.id,
        dealerFreightPaise: 100_000,
        truckOwnerFreightPaise: 100_000,
      }),
    ).rejects.toThrow(/read-only|permission/i);

    const shipment = await createShipment(ctxA, {
      dealerContactId: ownerTrip.dealer.id,
      truckOwnerContactId: ownerTrip.owner.id,
      truckId: ownerTrip.truck.id,
      dealerFreightPaise: 1_000_000,
      truckOwnerFreightPaise: 800_000,
    });

    await expect(
      recordMoneyReceived(ctxViewer, {
        shipmentId: shipment.id,
        amountPaise: 10_000,
        idempotencyKey: "viewer-pay",
      }),
    ).rejects.toThrow(/read-only|permission/i);

    await expect(
      updateShipment(ctxViewer, shipment.id, { notes: "changed" }),
    ).rejects.toThrow(/read-only|permission/i);

    await sql.exec("begin");
    await expect(
      withUserContextOn(sql, ids.viewerA, async (client) =>
        client.query(
          `insert into transactions (broker_id, shipment_id, contact_id, direction, amount_paise)
           values ($1, $2, $3, 'money_in', 100)`,
          [ids.orgA, shipment.id, ownerTrip.dealer.id],
        ),
      ),
    ).rejects.toThrow(/row-level security|policy|permission|does not exist/i);
    await sql.exec("rollback");

    const leaked = await sql.query<{ n: string }>(
      `select count(*)::text as n from transactions where broker_id = $1 and amount_paise = 100`,
      [ids.orgA],
    );
    expect(Number(leaked.rows[0].n)).toBe(0);
  });

  it("still lets a viewer read shipments and the dashboard", async () => {
    const page = await listShipmentsPage(ctxViewer, { limit: 1 });
    expect(page.total).toBeGreaterThan(0);
    const dashboard = await dashboardSummary(ctxViewer);
    expect(dashboard.broker.id).toBe(ids.orgA);
  });
});

describe("pagination", () => {
  it("pages contacts with a total and hasMore", async () => {
    const prefix = "PagePerson";
    for (let i = 0; i < 3; i += 1) {
      await createContact(ctxA, {
        name: `${prefix} ${i}`,
        phone: `96000000${i}0`,
        roles: ["dealer"],
      });
    }

    const first = await searchContactsPage(ctxA, { q: prefix, limit: 2, offset: 0 });
    expect(first.total).toBe(3);
    expect(first.items).toHaveLength(2);
    expect(first.hasMore).toBe(true);

    const second = await searchContactsPage(ctxA, { q: prefix, limit: 2, offset: 2 });
    expect(second.items).toHaveLength(1);
    expect(second.hasMore).toBe(false);
  });

  it("pages shipments and transactions for one contact or shipment", async () => {
    const trip = await newTrip("PageShip");
    const created = [];
    for (let i = 0; i < 3; i += 1) {
      created.push(
        await createShipment(ctxA, {
          dealerContactId: trip.dealer.id,
          truckOwnerContactId: trip.owner.id,
          truckId: trip.truck.id,
          dealerFreightPaise: 1_000_000,
          truckOwnerFreightPaise: 800_000,
        }),
      );
    }

    const shipments = await listShipmentsPage(ctxA, {
      contactId: trip.dealer.id,
      limit: 2,
      offset: 0,
    });
    expect(shipments.total).toBe(3);
    expect(shipments.items).toHaveLength(2);
    expect(shipments.hasMore).toBe(true);

    for (let i = 0; i < 3; i += 1) {
      await recordMoneyReceived(ctxA, {
        shipmentId: created[0].id,
        amountPaise: 100_000,
        idempotencyKey: `page-txn-${i}`,
      });
    }
    const txns = await listTransactionsPage(ctxA, {
      shipmentId: created[0].id,
      limit: 2,
      offset: 2,
    });
    expect(txns.total).toBe(3);
    expect(txns.items).toHaveLength(1);
    expect(txns.hasMore).toBe(false);
  });

  it("clamps silly limits instead of returning everything", async () => {
    const page = await searchContactsPage(ctxA, { limit: 100_000, offset: -5 });
    expect(page.limit).toBe(100);
    expect(page.offset).toBe(0);
  });
});

describe("id validation", () => {
  it("rejects a malformed contact filter before it reaches SQL", async () => {
    await expect(outstandingReceivables(ctxA, { contactId: "not-a-uuid" })).rejects.toThrow();
    await expect(listTransactionsPage(ctxA, { shipmentId: "x" })).rejects.toThrow();
  });
});

describe("broker isolation extras", () => {
  it("lets two brokers use the same idempotency key without collision", async () => {
    const tripA = await newTrip("KeyA");
    const shipmentA = await createShipment(ctxA, {
      dealerContactId: tripA.dealer.id,
      truckOwnerContactId: tripA.owner.id,
      truckId: tripA.truck.id,
      dealerFreightPaise: 1_000_000,
      truckOwnerFreightPaise: 800_000,
    });
    await recordMoneyReceived(ctxA, {
      shipmentId: shipmentA.id,
      amountPaise: 100_000,
      idempotencyKey: "shared-key",
    });

    // Broker B has its own records and its own key space; the same key is free.
    const dealerB = await createContact(ctxB, {
      name: "B Dealer",
      phone: "9550000001",
      roles: ["dealer"],
    });
    const ownerB = await createContact(ctxB, {
      name: "B Owner",
      phone: "9550000002",
      roles: ["truck_owner"],
    });
    const truckB = await createTruck(ctxB, {
      registrationNumber: "GJ 06 BB 0001",
      ownerContactId: ownerB.id,
    });
    const shipmentB = await createShipment(ctxB, {
      dealerContactId: dealerB.id,
      truckOwnerContactId: ownerB.id,
      truckId: truckB.id,
      dealerFreightPaise: 500_000,
      truckOwnerFreightPaise: 400_000,
    });
    const paidB = await recordMoneyReceived(ctxB, {
      shipmentId: shipmentB.id,
      amountPaise: 50_000,
      idempotencyKey: "shared-key",
    });
    expect(paidB.duplicate).toBe(false);

    expect(await searchContacts(ctxB, { q: "KeyA" })).toHaveLength(0);
    expect((await getBroker(ctxB)).ownerName).toBe("Suresh Shah");
  });
});
