/**
 * Test helper: open the local PGlite database through the real application
 * connection, so the single-writer lock is exercised exactly as the dev server
 * uses it.
 *
 * Usage: node --import tsx scripts/pglite-holder.ts <dir> <mode> [holdMs]
 * Modes: hold | write | check | fail
 * Protocol on stdout: READY, WROTE, CLOSED, LOCKED:<message>, MARKER:<value>
 */

import path from "node:path";

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

async function main(): Promise<void> {
  const [dir, mode = "hold", holdMsArg = "1000"] = process.argv.slice(2);
  if (!dir) {
    console.error("missing directory");
    process.exit(2);
  }
  process.env.PGLITE_DATA_DIR = path.resolve(dir);
  delete process.env.DATABASE_URL;

  const { systemSql, closeLocalDatabase } = await import("../lib/db/connection");

  try {
    const sql = await systemSql();
    say("READY");

    if (mode === "write") {
      await sql.exec("create table if not exists dev_lock_probe (id text primary key, note text)");
      await sql.query("insert into dev_lock_probe (id, note) values ($1,$2) on conflict (id) do nothing", [
        "probe-1",
        "written before the second writer was rejected",
      ]);
      say("WROTE");
    }

    if (mode === "check") {
      const result = await sql.query<{ note: string }>("select note from dev_lock_probe where id = 'probe-1'");
      say(`MARKER:${result.rows[0]?.note ?? "<missing>"}`);
    }

    if (mode === "fail") {
      say("UNEXPECTED_OPEN");
      await closeLocalDatabase();
      process.exit(4);
    }

    const holdMs = Number(holdMsArg);
    await new Promise((resolve) => setTimeout(resolve, Number.isFinite(holdMs) ? holdMs : 1000));
    await closeLocalDatabase();
    say("CLOSED");
    process.exit(0);
  } catch (error) {
    const name = (error as { name?: string }).name;
    const message = error instanceof Error ? error.message : String(error);
    if (name === "DatabaseLockedError" || /already open by/.test(message)) {
      say(`LOCKED:${message}`);
      process.exit(3);
    }
    say(`ERROR:${message}`);
    process.exit(5);
  }
}

void main();
