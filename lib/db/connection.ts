/**
 * Database access.
 *
 * Two drivers, one SQL dialect:
 *  - "local"    : embedded Postgres (PGlite) in .data/pglite — zero setup, same
 *                 engine family and the same migrations as production.
 *  - "postgres" : any Postgres connection string, including a Supabase project
 *                 (Settings → Database → Connection string).
 *
 * Tenant isolation is enforced by Postgres Row Level Security, not by
 * application code. `withUserContext()` starts a transaction, switches to the
 * `authenticated` role and sets `app.user_id`, so every query in the callback is
 * filtered by the same policies a Supabase client would face.
 *
 * `systemSql()` deliberately bypasses RLS (the role in DATABASE_URL is the table
 * owner). Use it only for bootstrap paths — registration, seeding, ingestion
 * after a device token has been validated — and always filter by org_id by hand.
 */

import path from "node:path";
import { mkdir, readdir, readFile } from "node:fs/promises";

export type Row = Record<string, unknown>;

export interface SqlClient {
  query<T = Row>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<void>;
}

export interface PgLikeError extends Error {
  code?: string;
  detail?: string;
  constraint?: string;
}

const MIGRATIONS_DIR = path.join(process.cwd(), "supabase", "migrations");
const LOCAL_DATA_DIR = path.join(process.cwd(), ".data", "pglite");

export function isLocalDatabase(): boolean {
  return !process.env.DATABASE_URL;
}

/**
 * Test seam. The finance test suite builds a fresh in-memory database and
 * installs it here, so the production code paths (withUserContext and the RLS
 * policies) are exercised exactly as they are at runtime. Never set in app code.
 */
let testSql: SqlClient | null = null;
export function useTestDatabase(sql: SqlClient | null): void {
  testSql = sql;
}

// ---------------------------------------------------------------------------
// Migration runner
// ---------------------------------------------------------------------------
export async function runMigrations(sql: SqlClient, options: { quiet?: boolean } = {}): Promise<string[]> {
  await sql.exec(
    "create table if not exists app_migrations (id text primary key, applied_at timestamptz not null default now())",
  );
  const applied = await sql.query<{ id: string }>("select id from app_migrations");
  const done = new Set(applied.rows.map((r) => r.id));

  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
  const newlyApplied: string[] = [];

  for (const file of files) {
    if (done.has(file)) continue;
    const contents = await readFile(path.join(MIGRATIONS_DIR, file), "utf8");
    await sql.exec("begin");
    try {
      await sql.exec(contents);
      await sql.query("insert into app_migrations (id) values ($1)", [file]);
      await sql.exec("commit");
      newlyApplied.push(file);
      if (!options.quiet) console.log(`[db] applied migration ${file}`);
    } catch (error) {
      await sql.exec("rollback");
      throw new Error(`Migration ${file} failed: ${(error as Error).message}`, { cause: error });
    }
  }
  return newlyApplied;
}

// ---------------------------------------------------------------------------
// Local driver (PGlite)
// ---------------------------------------------------------------------------
interface LocalState {
  client: import("@electric-sql/pglite").PGlite | null;
  ready: Promise<void> | null;
  lock: Promise<unknown>;
}

const globalForDb = globalThis as unknown as { __ffiLocal?: LocalState };

function localState(): LocalState {
  if (!globalForDb.__ffiLocal) {
    globalForDb.__ffiLocal = { client: null, ready: null, lock: Promise.resolve() };
  }
  return globalForDb.__ffiLocal;
}

function pgliteClient(): SqlClient & { close: () => Promise<void> } {
  const state = localState();
  if (!state.client) throw new Error("Local database has not been initialised");
  const client = state.client;
  return {
    async query<T = Row>(sql: string, params?: unknown[]) {
      const result = await client.query<T>(sql, params as unknown[] | undefined);
      return { rows: result.rows };
    },
    async exec(sql: string) {
      await client.exec(sql);
    },
    async close() {
      await client.close();
    },
  };
}

async function getLocalSql(): Promise<SqlClient> {
  const state = localState();
  if (!state.ready) {
    state.ready = (async () => {
      const { PGlite } = await import("@electric-sql/pglite");
      // PGlite creates the database directory itself but not its parents.
      await mkdir(path.dirname(LOCAL_DATA_DIR), { recursive: true });
      const client = new PGlite(LOCAL_DATA_DIR);
      await client.waitReady;
      state.client = client;
      await runMigrations(pgliteClient());
    })();
  }
  await state.ready;
  return pgliteClient();
}

/** Serialises work on the single embedded connection (transactions must not interleave). */
function withLocalLock<T>(fn: () => Promise<T>): Promise<T> {
  const state = localState();
  const run = state.lock.then(fn, fn);
  state.lock = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

// ---------------------------------------------------------------------------
// Postgres driver (Supabase or any Postgres)
// ---------------------------------------------------------------------------
interface PgState {
  pool: import("pg").Pool | null;
}

const globalForPg = globalThis as unknown as { __ffiPg?: PgState };

function pgPool(): import("pg").Pool {
  if (!globalForPg.__ffiPg) globalForPg.__ffiPg = { pool: null };
  if (!globalForPg.__ffiPg.pool) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { Pool } = require("pg") as typeof import("pg");
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL is not set");
    globalForPg.__ffiPg.pool = new Pool({
      connectionString,
      max: Number(process.env.DATABASE_POOL_MAX ?? 5),
      ssl: process.env.DATABASE_SSL === "disable" ? false : { rejectUnauthorized: false },
    });
  }
  return globalForPg.__ffiPg.pool;
}

function pgClientAdapter(client: import("pg").PoolClient): SqlClient {
  return {
    async query<T = Row>(sql: string, params?: unknown[]) {
      const result = await client.query(sql, params as unknown[]);
      return { rows: result.rows as T[] };
    },
    async exec(sql: string) {
      await client.query(sql);
    },
  };
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
export async function systemSql(): Promise<SqlClient> {
  if (testSql) return testSql;
  if (isLocalDatabase()) return getLocalSql();
  const client = await pgPool().connect();
  return {
    async query<T = Row>(sql: string, params?: unknown[]) {
      const result = await client.query(sql, params as unknown[]);
      return { rows: result.rows as T[] };
    },
    async exec(sql: string) {
      await client.query(sql);
    },
  };
}

/** Run `fn` inside a system transaction (RLS bypassed — scope by org_id yourself). */
export async function withSystemTransaction<T>(fn: (sql: SqlClient) => Promise<T>): Promise<T> {
  if (testSql) {
    const sql = testSql;
    await sql.exec("begin");
    try {
      const result = await fn(sql);
      await sql.exec("commit");
      return result;
    } catch (error) {
      await sql.exec("rollback");
      throw error;
    }
  }

  if (isLocalDatabase()) {
    return withLocalLock(async () => {
      const sql = await getLocalSql();
      await sql.exec("begin");
      try {
        const result = await fn(sql);
        await sql.exec("commit");
        return result;
      } catch (error) {
        await sql.exec("rollback");
        throw error;
      }
    });
  }

  const client = await pgPool().connect();
  const sql = pgClientAdapter(client);
  try {
    await sql.exec("begin");
    const result = await fn(sql);
    await sql.exec("commit");
    return result;
  } catch (error) {
    await sql.exec("rollback");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Switches an existing transaction to the `authenticated` role with the given
 * user. Callers must own the surrounding transaction (SET LOCAL reverts at
 * commit/rollback). Exported for integration tests.
 */
export async function withUserContextOn<T>(
  sql: SqlClient,
  userId: string,
  fn: (sql: SqlClient) => Promise<T>,
): Promise<T> {
  await sql.query("select set_config('app.user_id', $1, true)", [userId]);
  await sql.exec("set local role authenticated");
  return fn(sql);
}

/**
 * Run `fn` as an authenticated end user. RLS policies see app.current_user_id()
 * and only return rows the user's organisations own.
 */
export async function withUserContext<T>(
  userId: string,
  fn: (sql: SqlClient) => Promise<T>,
): Promise<T> {
  const run = async (sql: SqlClient) => withUserContextOn(sql, userId, fn);

  if (testSql) {
    const sql = testSql;
    await sql.exec("begin");
    try {
      const result = await run(sql);
      await sql.exec("commit");
      return result;
    } catch (error) {
      await sql.exec("rollback");
      throw error;
    }
  }

  if (isLocalDatabase()) {
    return withLocalLock(async () => {
      const sql = await getLocalSql();
      await sql.exec("begin");
      try {
        const result = await run(sql);
        await sql.exec("commit");
        return result;
      } catch (error) {
        await sql.exec("rollback");
        throw error;
      }
    });
  }

  const client = await pgPool().connect();
  const sql = pgClientAdapter(client);
  try {
    await sql.exec("begin");
    const result = await run(sql);
    await sql.exec("commit");
    return result;
  } catch (error) {
    await sql.exec("rollback");
    throw error;
  } finally {
    client.release();
  }
}

/** Fresh in-memory database with migrations applied — used by the test suite. */
export async function createInMemoryDatabase(): Promise<{ sql: SqlClient; close: () => Promise<void> }> {
  const { PGlite } = await import("@electric-sql/pglite");
  const client = new PGlite();
  await client.waitReady;
  const sql: SqlClient = {
    async query<T = Row>(text: string, params?: unknown[]) {
      const result = await client.query<T>(text, params as unknown[] | undefined);
      return { rows: result.rows };
    },
    async exec(text: string) {
      await client.exec(text);
    },
  };
  await runMigrations(sql, { quiet: true });
  return { sql, close: () => client.close() };
}
