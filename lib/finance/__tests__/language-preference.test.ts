/** Language preference: save, load, validation and organisation isolation. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createInMemoryDatabase,
  useTestDatabase,
  withUserContextOn,
  type SqlClient,
} from "@/lib/db/connection";
import {
  isValidLanguage,
  loadLanguageForUser,
  saveLanguageForUser,
} from "@/lib/finance/language-preference";
import { registerBroker } from "../brokers";
import type { AppContext } from "@/lib/auth/context";

let db: { sql: SqlClient; close: () => Promise<void> };
let sql: SqlClient;

const userA = "11111111-1111-4111-8111-111111111111";
const userB = "22222222-2222-4222-8222-222222222222";
const orgA = "aaaaaaaa-1111-4111-8111-111111111111";
const orgB = "bbbbbbbb-2222-4222-8222-222222222222";

const ctxA: AppContext = {
  userId: userA,
  email: "owner-a@example.com",
  orgId: orgA,
  orgName: "Gujarat Freight A",
  role: "owner",
  canWrite: true,
};
const ctxB: AppContext = {
  userId: userB,
  email: "owner-b@example.com",
  orgId: orgB,
  orgName: "Surat Logistics B",
  role: "owner",
  canWrite: true,
};

beforeAll(async () => {
  db = await createInMemoryDatabase();
  sql = db.sql;
  useTestDatabase(sql);

  await sql.query(
    `insert into auth.users (id, email) values ($1, 'owner-a@example.com'), ($2, 'owner-b@example.com')`,
    [userA, userB],
  );
  await sql.query(
    `insert into organizations (id, name, created_by) values ($1, 'Gujarat Freight A', $2), ($3, 'Surat Logistics B', $4)`,
    [orgA, userA, orgB, userB],
  );
  await sql.query(
    `insert into organization_members (org_id, user_id, role) values ($1, $2, 'owner'), ($3, $4, 'owner')`,
    [orgA, userA, orgB, userB],
  );

  await registerBroker(ctxA, { ownerName: "Ramesh Patel", phone: "9876543210" });
  await registerBroker(ctxB, { ownerName: "Suresh Shah", phone: "9822000011" });
});

afterAll(async () => {
  useTestDatabase(null);
  await db.close();
});

describe("isValidLanguage", () => {
  it("accepts en, hi and gu", () => {
    expect(isValidLanguage("en")).toBe(true);
    expect(isValidLanguage("hi")).toBe(true);
    expect(isValidLanguage("gu")).toBe(true);
  });

  it("rejects anything else", () => {
    expect(isValidLanguage("fr")).toBe(false);
    expect(isValidLanguage("")).toBe(false);
    expect(isValidLanguage("en-US")).toBe(false);
  });
});

describe("language preference", () => {
  it("rejects an invalid language before touching the database", async () => {
    const result = await saveLanguageForUser(userA, "fr");
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/invalid/i);
  });

  it("saves and reads the user's own language", async () => {
    expect((await saveLanguageForUser(userA, "hi")).success).toBe(true);
    expect(await loadLanguageForUser(userA)).toBe("hi");

    expect((await saveLanguageForUser(userA, "gu")).success).toBe(true);
    expect(await loadLanguageForUser(userA)).toBe("gu");
  });

  it("returns null when the user has no broker profile", async () => {
    const outsider = "33333333-3333-4333-8333-333333333333";
    await sql.query(`insert into auth.users (id, email) values ($1, 'no-broker@example.com')`, [
      outsider,
    ]);
    expect(await loadLanguageForUser(outsider)).toBeNull();
  });
});

describe("organisation isolation", () => {
  it("a save for user A does not change user B's profile", async () => {
    await saveLanguageForUser(userA, "hi");
    await saveLanguageForUser(userB, "en");

    expect(await loadLanguageForUser(userA)).toBe("hi");
    expect(await loadLanguageForUser(userB)).toBe("en");
  });

  it("row level security blocks a write to another organisation's broker", async () => {
    await saveLanguageForUser(userA, "hi");
    await saveLanguageForUser(userB, "en");

    await sql.exec("begin");
    try {
      const changed = await withUserContextOn(sql, userA, async (client) => {
        const result = await client.query<{ id: string }>(
          `update brokers set preferred_language = 'gu' where id = $1 returning id`,
          [orgB],
        );
        return result.rows.length;
      });
      await sql.exec("commit");
      expect(changed).toBe(0);
    } catch (error) {
      await sql.exec("rollback");
      throw error;
    }

    expect(await loadLanguageForUser(userB)).toBe("en");
  });
});
