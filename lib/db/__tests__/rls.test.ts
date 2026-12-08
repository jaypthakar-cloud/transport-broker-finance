/**
 * Tenant isolation is the one thing a multi-tenant fleet product cannot get
 * wrong, so it is tested against the real schema and the real policies — not a
 * mock. Two organisations, two users, one shared database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createInMemoryDatabase, withUserContextOn, type SqlClient } from "../connection";

let db: { sql: SqlClient; close: () => Promise<void> };
let sql: SqlClient;

const ids = {
  userA: "11111111-1111-4111-8111-111111111111",
  userB: "22222222-2222-4222-8222-222222222222",
  viewerA: "33333333-3333-4333-8333-333333333333",
  orgA: "aaaaaaaa-1111-4111-8111-111111111111",
  orgB: "bbbbbbbb-2222-4222-8222-222222222222",
  vehicleA: "cccccccc-1111-4111-8111-111111111111",
  vehicleB: "dddddddd-2222-4222-8222-222222222222",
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

  await sql.query(
    `insert into auth.users (id, email) values ($1,'owner-a@example.com'), ($2,'owner-b@example.com'), ($3,'viewer-a@example.com')`,
    [ids.userA, ids.userB, ids.viewerA],
  );
  await sql.query(
    `insert into organizations (id, name, created_by) values ($1,'Gujarat Freight A',$2), ($3,'Surat Logistics B',$4)`,
    [ids.orgA, ids.userA, ids.orgB, ids.userB],
  );
  await sql.query(
    `insert into organization_members (org_id, user_id, role) values
       ($1,$2,'owner'), ($3,$4,'owner'), ($1,$5,'viewer')`,
    [ids.orgA, ids.userA, ids.orgB, ids.userB, ids.viewerA],
  );
  await sql.query(
    `insert into vehicles (id, org_id, registration_number, tank_capacity_litres, expected_mileage_kmpl)
     values ($1,$2,'GJ-01-AA-1111',300,4), ($3,$4,'GJ-05-BB-2222',250,5)`,
    [ids.vehicleA, ids.orgA, ids.vehicleB, ids.orgB],
  );
});

afterAll(async () => {
  await db.close();
});

describe("row level security", () => {
  it("shows a user only their own organisation", async () => {
    const orgs = await asUser(ids.userA, async (c) =>
      (await c.query<{ name: string }>("select name from organizations")).rows.map((r) => r.name),
    );
    expect(orgs).toEqual(["Gujarat Freight A"]);
  });

  it("hides another organisation's vehicles even with a direct filter", async () => {
    const rows = await asUser(ids.userA, async (c) =>
      (await c.query<{ id: string }>("select id from vehicles")).rows,
    );
    expect(rows.map((r) => r.id)).toEqual([ids.vehicleA]);
  });

  it("returns nothing when a user deliberately asks for someone else's org", async () => {
    const rows = await asUser(ids.userA, async (c) =>
      (await c.query("select id from vehicles where org_id = $1", [ids.orgB])).rows,
    );
    expect(rows).toHaveLength(0);
  });

  it("blocks a user from inserting into another organisation", async () => {
    await expect(
      asUser(ids.userA, async (c) =>
        c.query(
          `insert into vehicles (org_id, registration_number) values ($1,'GJ-99-ZZ-9999')`,
          [ids.orgB],
        ),
      ),
    ).rejects.toThrow(/row-level security|policy/i);
  });

  it("allows an owner to create a vehicle in their own organisation", async () => {
    await asUser(ids.userA, async (c) => {
      await c.query(`insert into vehicles (org_id, registration_number) values ($1,'GJ-01-AA-2222')`, [ids.orgA]);
    });
    const count = await asUser(ids.userA, async (c) =>
      Number((await c.query<{ n: string }>("select count(*)::text as n from vehicles")).rows[0].n),
    );
    expect(count).toBe(2);
  });

  it("keeps a read-only viewer from writing", async () => {
    await expect(
      asUser(ids.viewerA, async (c) =>
        c.query(`insert into vehicles (org_id, registration_number) values ($1,'GJ-01-AA-3333')`, [ids.orgA]),
      ),
    ).rejects.toThrow(/row-level security|policy/i);
  });

  it("lets a viewer read", async () => {
    const rows = await asUser(ids.viewerA, async (c) =>
      (await c.query("select id from vehicles")).rows,
    );
    expect(rows.length).toBeGreaterThan(0);
  });

  it("never lets one org read another org's fuel readings", async () => {
    await sql.query(
      `insert into fuel_readings (org_id, vehicle_id, recorded_at, fuel_litres, source)
       values ($1,$2, now(), 120, 'fuel_sensor'), ($3,$4, now(), 90, 'fuel_sensor')`,
      [ids.orgA, ids.vehicleA, ids.orgB, ids.vehicleB],
    );

    const seenByA = await asUser(ids.userA, async (c) =>
      (await c.query<{ fuel_litres: number }>("select fuel_litres from fuel_readings")).rows,
    );
    expect(seenByA).toHaveLength(1);
    expect(Number(seenByA[0].fuel_litres)).toBe(120);
  });
});
