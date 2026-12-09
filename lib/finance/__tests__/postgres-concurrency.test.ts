/**
 * REAL PostgreSQL concurrency test.
 *
 * This file does not run against the embedded single-connection test database.
 * It runs only when TEST_DATABASE_URL points at a disposable PostgreSQL
 * database whose name contains "test". It drops and recreates the `public`,
 * `app` and `auth` schemas, then applies every migration and races independent
 * connections.
 *
 *   TEST_DATABASE_URL=postgresql://user:pass@host:5432/broker_finance_test \
 *     npx vitest run lib/finance/__tests__/postgres-concurrency.test.ts
 *
 * Each test creates its own shipment so one test's payments can never change
 * another test's starting balance.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { runMigrations, type SqlClient } from "@/lib/db/connection";

const connectionString = process.env.TEST_DATABASE_URL ?? "";
const databaseName = (() => {
  if (!connectionString) return "";
  try {
    return new URL(connectionString).pathname.replace(/^\//, "");
  } catch {
    return "";
  }
})();
// A disposable database only: the name must say "test". This file drops schemas.
const enabled = connectionString.length > 0 && /test/i.test(databaseName);

const USER_ID = "11111111-1111-4111-8111-111111111111";
const ORG_ID = "aaaaaaaa-1111-4111-8111-111111111111";
const DEALER_ID = "cccccccc-1111-4111-8111-111111111111";
const OWNER_ID = "dddddddd-1111-4111-8111-111111111111";
const TRUCK_ID = "eeeeeeee-1111-4111-8111-111111111111";

let pool: Pool;

async function withAuthenticated<T>(client: PoolClient, fn: () => Promise<T>): Promise<T> {
  await client.query("begin");
  try {
    await client.query("select set_config('app.user_id', $1, true)", [USER_ID]);
    await client.query("set local role authenticated");
    const result = await fn();
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback");
    throw error;
  }
}

/** A fresh shipment per test, so tests never share a balance. */
async function newShipment(dealerFreight = 10_000_000, ownerFreight = 8_000_000): Promise<string> {
  const id = randomUUID();
  await pool.query(
    `insert into shipments (id, broker_id, dealer_contact_id, truck_owner_contact_id, truck_id,
       dealer_freight_paise, truck_owner_freight_paise)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [id, ORG_ID, DEALER_ID, OWNER_ID, TRUCK_ID, dealerFreight, ownerFreight],
  );
  return id;
}

describe.skipIf(!enabled)("real PostgreSQL concurrency", () => {
  beforeAll(async () => {
    pool = new Pool({ connectionString, max: 6 });

    await pool.query("drop schema if exists public cascade");
    await pool.query("drop schema if exists app cascade");
    await pool.query("drop schema if exists auth cascade");
    await pool.query("create schema public");
    await pool.query("grant all on schema public to public");

    const adapter: SqlClient = {
      async query<T>(text: string, params?: unknown[]) {
        const result = await pool.query(text, params as unknown[]);
        return { rows: result.rows as T[] };
      },
      async exec(text: string) {
        await pool.query(text);
      },
    };
    await runMigrations(adapter, { quiet: true });

    await pool.query(`insert into auth.users (id, email) values ($1, 'race@example.com')`, [USER_ID]);
    await pool.query(`insert into organizations (id, name) values ($1, 'Race Test Broker')`, [ORG_ID]);
    await pool.query(
      `insert into organization_members (org_id, user_id, role) values ($1, $2, 'owner')`,
      [ORG_ID, USER_ID],
    );
    await pool.query(`insert into brokers (id, owner_name, phone) values ($1, 'Owner', '9876543210')`, [
      ORG_ID,
    ]);
    await pool.query(
      `insert into contacts (id, broker_id, name, phone, roles) values
         ($1, $3, 'Race Dealer', '9876500001', '{dealer}'),
         ($2, $3, 'Race Owner', '9876500002', '{truck_owner}')`,
      [DEALER_ID, OWNER_ID, ORG_ID],
    );
    await pool.query(
      `insert into trucks (id, broker_id, owner_contact_id, registration_number)
       values ($1, $2, $3, 'GJ 01 RACE 1')`,
      [TRUCK_ID, ORG_ID, OWNER_ID],
    );
  }, 120_000);

  afterAll(async () => {
    await pool?.end();
  });

  it("concurrent overpayment: two different keys whose sum exceeds the freight, one wins", async () => {
    const shipmentId = await newShipment(10_000_000, 8_000_000);
    const clientA = await pool.connect();
    const clientB = await pool.connect();
    try {
      const pay = (client: PoolClient, key: string) =>
        withAuthenticated(client, () =>
          client.query(
            `insert into transactions (broker_id, shipment_id, contact_id, direction, amount_paise, idempotency_key)
             values ($1, $2, $3, 'money_in', 6000000, $4)`,
            [ORG_ID, shipmentId, DEALER_ID, key],
          ),
        );

      const results = await Promise.allSettled([pay(clientA, "race-key-a"), pay(clientB, "race-key-b")]);
      const fulfilled = results.filter((result) => result.status === "fulfilled");
      const rejected = results.filter((result) => result.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect((rejected[0] as PromiseRejectedResult).reason.message).toMatch(/exceeds the agreed amount/i);

      const sum = await pool.query<{ total: string }>(
        `select coalesce(sum(amount_paise), 0)::text as total from transactions where shipment_id = $1`,
        [shipmentId],
      );
      expect(Number(sum.rows[0].total)).toBe(6_000_000);
    } finally {
      clientA.release();
      clientB.release();
    }
  });

  it("duplicate idempotency keys: parallel submissions create one row", async () => {
    const shipmentId = await newShipment();
    const clientA = await pool.connect();
    const clientB = await pool.connect();
    const insert = (client: PoolClient) =>
      withAuthenticated(client, () =>
        client.query(
          `insert into transactions (broker_id, shipment_id, contact_id, direction, amount_paise, idempotency_key)
           values ($1, $2, $3, 'money_in', 1000000, 'race-key-same')`,
          [ORG_ID, shipmentId, DEALER_ID],
        ),
      );

    try {
      const results = await Promise.allSettled([insert(clientA), insert(clientB)]);
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);

      const rows = await pool.query<{ n: string }>(
        `select count(*)::text as n from transactions where broker_id = $1 and idempotency_key = 'race-key-same'`,
        [ORG_ID],
      );
      expect(Number(rows.rows[0].n)).toBe(1);
    } finally {
      clientA.release();
      clientB.release();
    }
  });

  it("freight reduction while a payment is in flight is rejected after the lock releases", async () => {
    const shipmentId = await newShipment(10_000_000, 8_000_000);
    const payer = await pool.connect();
    const editor = await pool.connect();
    try {
      // An uncommitted payment holds the row lock on the shipment.
      await payer.query("begin");
      await payer.query("select set_config('app.user_id', $1, true)", [USER_ID]);
      await payer.query("set local role authenticated");
      await payer.query(
        `insert into transactions (broker_id, shipment_id, contact_id, direction, amount_paise, idempotency_key)
         values ($1, $2, $3, 'money_in', 8000000, 'race-key-freight')`,
        [ORG_ID, shipmentId, DEALER_ID],
      );

      // The edit blocks on that lock, then sees the money once the payment commits.
      const edit = withAuthenticated(editor, () =>
        editor.query(`update shipments set dealer_freight_paise = 5000000 where id = $1`, [shipmentId]),
      );
      await new Promise((resolve) => setTimeout(resolve, 400));
      await payer.query("commit");

      await expect(edit).rejects.toThrow(/reduced below the money already received/i);

      const freight = await pool.query<{ dealer_freight_paise: string }>(
        `select dealer_freight_paise::text from shipments where id = $1`,
        [shipmentId],
      );
      expect(Number(freight.rows[0].dealer_freight_paise)).toBe(10_000_000);
    } finally {
      payer.release();
      editor.release();
    }
  });

  it("parallel freight updates keep the milestone schedule equal to the final freight", async () => {
    const shipmentId = await newShipment();
    const clientA = await pool.connect();
    const clientB = await pool.connect();
    try {
      const update = (client: PoolClient, freight: number) =>
        withAuthenticated(client, () =>
          client.query(`update shipments set dealer_freight_paise = $1 where id = $2`, [freight, shipmentId]),
        );

      const results = await Promise.allSettled([update(clientA, 12_000_000), update(clientB, 13_000_000)]);
      expect(results.filter((result) => result.status === "fulfilled").length).toBeGreaterThanOrEqual(1);

      const row = await pool.query<{ freight: string; milestones: string }>(
        `select s.dealer_freight_paise::text as freight,
                (select coalesce(sum(m.amount_paise), 0)::text
                 from payment_milestones m
                 where m.shipment_id = s.id and m.side = 'dealer_receivable'
                   and m.status <> 'cancelled') as milestones
         from shipments s where s.id = $1`,
        [shipmentId],
      );
      expect(Number(row.rows[0].milestones)).toBe(Number(row.rows[0].freight));
    } finally {
      clientA.release();
      clientB.release();
    }
  });

  it("a rolled-back payment leaves no ledger row and no balance change", async () => {
    const shipmentId = await newShipment();
    const before = await pool.query<{ total: string }>(
      `select coalesce(sum(amount_paise), 0)::text as total from transactions where shipment_id = $1`,
      [shipmentId],
    );

    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("select set_config('app.user_id', $1, true)", [USER_ID]);
      await client.query("set local role authenticated");
      await client.query(
        `insert into transactions (broker_id, shipment_id, contact_id, direction, amount_paise, idempotency_key)
         values ($1, $2, $3, 'money_in', 1, 'race-key-rollback')`,
        [ORG_ID, shipmentId, DEALER_ID],
      );
      await client.query("rollback");
    } finally {
      client.release();
    }

    const after = await pool.query<{ total: string; rows: string }>(
      `select coalesce(sum(amount_paise), 0)::text as total,
              count(*) filter (where idempotency_key = 'race-key-rollback')::text as rows
       from transactions where shipment_id = $1`,
      [shipmentId],
    );
    expect(after.rows[0].total).toBe(before.rows[0].total);
    expect(Number(after.rows[0].rows)).toBe(0);
  });
});
