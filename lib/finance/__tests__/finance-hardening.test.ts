/**
 * Handoff hardening tests.
 *
 * Covers the cases a frontend developer will hit: partial payments, reversal
 * and replacement, editing a shipment after money moved, attempts to reduce
 * agreed freight below money paid, cross-broker access, and repeat submissions.
 *
 * NOTE ON CONCURRENCY: the test database is a single-connection embedded
 * Postgres (PGlite). True parallel requests cannot run against it, so two
 * requests are sent one after the other here. The database guard (row lock plus
 * trigger) is what protects the balance in production; this suite proves the
 * guard's outcome, not simultaneous execution.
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
import { createTruck } from "../trucks";
import { createShipment, getShipment, updateShipment } from "../shipments";
import {
  listTransactions,
  recordMoneyPaid,
  recordMoneyReceived,
  reverseTransaction,
} from "../payments";
import { contactAccount, outstandingPayables, outstandingReceivables } from "../reports";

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

let counter = 0;
async function newTrip() {
  counter += 1;
  const suffix = String(counter).padStart(4, "0");
  const dealer = await createContact(ctxA, {
    name: `Dealer ${suffix}`,
    phone: `980000${suffix}`,
    roles: ["dealer"],
  });
  const owner = await createContact(ctxA, {
    name: `Owner ${suffix}`,
    phone: `981111${suffix}`,
    roles: ["truck_owner"],
  });
  const truck = await createTruck(ctxA, {
    registrationNumber: `GJ 02 HH ${suffix}`,
    ownerContactId: owner.id,
  });
  return { dealer, owner, truck };
}

async function newShipment(dealerPaise = 1_000_000, ownerPaise = 800_000) {
  const trip = await newTrip();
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
  await registerBroker(ctxA, { ownerName: "Ramesh Patel", phone: "9876543210" });
  await registerBroker(ctxB, { ownerName: "Suresh Shah", phone: "9822000011" });
});

afterAll(async () => {
  useTestDatabase(null);
  await db.close();
});

describe("cross-broker access", () => {
  it("hides contact accounts, transactions, payments and shipment updates from another broker", async () => {
    const { dealer, shipment } = await newShipment(2_000_000, 1_500_000);
    const payment = await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 500_000,
      idempotencyKey: "cross-1",
    });

    await expect(contactAccount(ctxB, dealer.id)).rejects.toThrow(/not found/i);
    await expect(reverseTransaction(ctxB, payment.transaction.id, { reason: "test" })).rejects.toThrow(
      /not found/i,
    );
    await expect(updateShipment(ctxB, shipment.id, { notes: "hacked" })).rejects.toThrow(/not found/i);
    expect(await listTransactions(ctxB, { shipmentId: shipment.id })).toHaveLength(0);
    expect(await outstandingReceivables(ctxB)).toHaveLength(0);
    expect(await outstandingPayables(ctxB)).toHaveLength(0);
    expect(await searchContacts(ctxB, { q: "Dealer" })).toHaveLength(0);

    const stillOwned = await getShipment(ctxA, shipment.id);
    expect(stillOwned.balance.dealerReceivedPaise).toBe(500_000);
    expect(stillOwned.notes).toBeNull();

    // Another broker cannot move money into A's shipment even with a valid UUID.
    await expect(
      recordMoneyPaid(ctxB, { shipmentId: shipment.id, amountPaise: 1000, idempotencyKey: "cross-2" }),
    ).rejects.toThrow(/not found/i);

    // No rows leak through the database role either.
    const leaked = await (async () => {
      await sql.exec("begin");
      try {
        const result = await withUserContextOn(sql, ids.userB, async (client) =>
          (
            await client.query<{ n: string }>(
              "select (select count(*) from shipments) + (select count(*) from transactions) as n",
            )
          ).rows[0].n,
        );
        await sql.exec("commit");
        return Number(result);
      } catch (error) {
        await sql.exec("rollback");
        throw error;
      }
    })();
    expect(leaked).toBe(0);
  });
});

describe("multiple partial payments", () => {
  it("records three part payments and keeps both sides separate", async () => {
    const { shipment } = await newShipment(1_000_000, 800_000);

    await recordMoneyReceived(ctxA, { shipmentId: shipment.id, amountPaise: 300_000, idempotencyKey: "part-1" });
    await recordMoneyReceived(ctxA, { shipmentId: shipment.id, amountPaise: 200_000, idempotencyKey: "part-2" });
    await recordMoneyPaid(ctxA, { shipmentId: shipment.id, amountPaise: 500_000, idempotencyKey: "part-3" });
    await recordMoneyReceived(ctxA, { shipmentId: shipment.id, amountPaise: 400_000, idempotencyKey: "part-4" });

    const detail = await getShipment(ctxA, shipment.id);
    expect(detail.shipmentDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(detail.transactions.every((row) => /^\d{4}-\d{2}-\d{2}$/.test(row.paymentDate))).toBe(true);
    expect(detail.balance.dealerReceivedPaise).toBe(900_000);
    expect(detail.balance.dealerOutstandingPaise).toBe(100_000);
    expect(detail.balance.truckOwnerPaidPaise).toBe(500_000);
    expect(detail.balance.truckOwnerOutstandingPaise).toBe(300_000);
    expect(detail.transactions).toHaveLength(4);

    const history = await listTransactions(ctxA, { shipmentId: shipment.id });
    expect(history).toHaveLength(4);
  });

  it("rejects the second request when two submissions together exceed the agreed amount", async () => {
    const { shipment } = await newShipment(1_000_000, 800_000);

    await recordMoneyReceived(ctxA, { shipmentId: shipment.id, amountPaise: 600_000, idempotencyKey: "race-a" });
    await expect(
      recordMoneyReceived(ctxA, { shipmentId: shipment.id, amountPaise: 600_000, idempotencyKey: "race-b" }),
    ).rejects.toThrow(/exceeds the agreed amount/i);

    const detail = await getShipment(ctxA, shipment.id);
    expect(detail.balance.dealerReceivedPaise).toBe(600_000);
    expect(detail.transactions).toHaveLength(1);
  });

  it("returns one transaction for a repeated idempotency key, even at the agreed limit", async () => {
    const { shipment } = await newShipment(1_000_000, 800_000);

    const first = await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 1_000_000,
      idempotencyKey: "repeat-full",
    });
    const second = await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 1_000_000,
      idempotencyKey: "repeat-full",
    });
    expect(second.duplicate).toBe(true);
    expect(second.transaction.id).toBe(first.transaction.id);

    const detail = await getShipment(ctxA, shipment.id);
    expect(detail.balance.dealerOutstandingPaise).toBe(0);
    expect(detail.transactions).toHaveLength(1);
  });
});

describe("reversal and replacement", () => {
  it("frees the amount after a reversal and accepts a replacement payment", async () => {
    const { shipment } = await newShipment(1_000_000, 800_000);

    const wrong = await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 400_000,
      idempotencyKey: "replace-1",
      notes: "Entered against the wrong shipment",
    });
    await reverseTransaction(ctxA, wrong.transaction.id, { reason: "Wrong shipment" });

    let detail = await getShipment(ctxA, shipment.id);
    expect(detail.balance.dealerReceivedPaise).toBe(0);
    expect(detail.balance.dealerOutstandingPaise).toBe(1_000_000);

    await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 400_000,
      idempotencyKey: "replace-2",
      notes: "Correct entry",
    });

    detail = await getShipment(ctxA, shipment.id);
    expect(detail.balance.dealerReceivedPaise).toBe(400_000);
    expect(detail.balance.dealerOutstandingPaise).toBe(600_000);
    expect(detail.transactions).toHaveLength(3);
    const reversed = detail.transactions.filter((row) => row.kind === "reversal");
    expect(reversed).toHaveLength(1);
  });
});

describe("editing a shipment after payments exist", () => {
  it("updates descriptive fields and status without touching the balance", async () => {
    const { shipment } = await newShipment(1_000_000, 800_000);
    await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 300_000,
      idempotencyKey: "edit-1",
    });

    const updated = await updateShipment(ctxA, shipment.id, {
      status: "delivered",
      goodsDescription: "Cotton bales, 120 bundles",
      deliveryLocation: "Surat",
      notes: "Unloaded at gate 3",
    });
    expect(updated.status).toBe("delivered");
    expect(updated.goodsDescription).toBe("Cotton bales, 120 bundles");
    expect(updated.deliveryLocation).toBe("Surat");
    expect(updated.deliveryDate).not.toBeNull();
    expect(updated.balance.dealerReceivedPaise).toBe(300_000);
    expect(updated.balance.dealerOutstandingPaise).toBe(700_000);
  });

  it("blocks a reduction below money already received or paid", async () => {
    const { shipment } = await newShipment(1_000_000, 800_000);
    await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 600_000,
      idempotencyKey: "reduce-1",
    });
    await recordMoneyPaid(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 500_000,
      idempotencyKey: "reduce-2",
    });

    await expect(
      updateShipment(ctxA, shipment.id, { dealerFreightPaise: 599_999 }),
    ).rejects.toThrow(/cannot be reduced below the money already received/i);
    await expect(
      updateShipment(ctxA, shipment.id, { truckOwnerFreightPaise: 499_999 }),
    ).rejects.toThrow(/cannot be reduced below the money already paid/i);

    const detail = await getShipment(ctxA, shipment.id);
    expect(detail.dealerFreightPaise).toBe(1_000_000);
    expect(detail.truckOwnerFreightPaise).toBe(800_000);
    expect(detail.balance.dealerOutstandingPaise).toBe(400_000);
  });

  it("allows an increase, and a decrease that stays above money already moved", async () => {
    const { shipment } = await newShipment(1_000_000, 800_000);
    await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 600_000,
      idempotencyKey: "raise-1",
    });

    const raised = await updateShipment(ctxA, shipment.id, { dealerFreightPaise: 1_200_000 });
    expect(raised.balance.dealerFreightPaise).toBe(1_200_000);
    expect(raised.balance.dealerOutstandingPaise).toBe(600_000);

    const lowered = await updateShipment(ctxA, shipment.id, { dealerFreightPaise: 700_000 });
    expect(lowered.balance.dealerOutstandingPaise).toBe(100_000);
    expect(lowered.balance.grossDifferencePaise).toBe(-100_000);
  });

  it("blocks changing the dealer, truck owner or truck after a payment", async () => {
    const { shipment, owner, dealer } = await newShipment(1_000_000, 800_000);
    await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 100_000,
      idempotencyKey: "swap-1",
    });

    const otherTruck = await createTruck(ctxA, {
      registrationNumber: "GJ 09 ZZ 7788",
      ownerContactId: owner.id,
    });

    await expect(
      updateShipment(ctxA, shipment.id, { truckOwnerFreightPaise: 700_000 }),
    ).resolves.toBeTruthy();

    await expect(
      sql.query(`update shipments set dealer_contact_id = $2 where id = $1`, [shipment.id, owner.id]),
    ).rejects.toThrow(/cannot be changed after a payment/i);
    await expect(
      sql.query(`update shipments set truck_id = $2 where id = $1`, [shipment.id, otherTruck.id]),
    ).rejects.toThrow(/cannot be changed after a payment/i);
    expect(dealer.id).not.toBe(owner.id);
  });

  it("allows a freight reduction after the only payment is reversed", async () => {
    const { shipment } = await newShipment(1_000_000, 800_000);
    const payment = await recordMoneyReceived(ctxA, {
      shipmentId: shipment.id,
      amountPaise: 900_000,
      idempotencyKey: "guard-reverse-1",
    });

    await expect(
      updateShipment(ctxA, shipment.id, { dealerFreightPaise: 500_000 }),
    ).rejects.toThrow(/cannot be reduced below the money already received/i);

    await reverseTransaction(ctxA, payment.transaction.id, { reason: "Agreed amount was wrong" });
    const lowered = await updateShipment(ctxA, shipment.id, { dealerFreightPaise: 500_000 });
    expect(lowered.dealerFreightPaise).toBe(500_000);
    expect(lowered.balance.dealerOutstandingPaise).toBe(500_000);
    expect(lowered.balance.dealerReceivedPaise).toBe(0);
  });
});
