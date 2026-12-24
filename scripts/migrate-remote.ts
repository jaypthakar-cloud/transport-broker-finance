/** Apply every unapplied SQL migration in order. Without a hosted URL, uses local PGlite. */
import { isLocalDatabase, migrationSql, runMigrations } from "../lib/db/connection";

async function main() {
  const local = isLocalDatabase();
  if (!local && ![process.env.DATABASE_URL, process.env.POSTGRES_URL, process.env.POSTGRES_PRISMA_URL].some((v) => v?.trim())) {
    throw new Error("Set DATABASE_URL, POSTGRES_URL, or POSTGRES_PRISMA_URL first");
  }
  const sql = await migrationSql();
  try {
    const applied = await runMigrations(sql);
    console.log(`[migrate] ${local ? "local PGlite" : "hosted Postgres"}: applied ${applied.length} migration(s)`);
  } finally {
    await sql.close();
  }
}

main().catch((error) => {
  console.error(`[migrate] ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
