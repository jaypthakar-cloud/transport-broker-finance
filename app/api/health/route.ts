import { isLocalDatabase, systemSql } from "@/lib/db/connection";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const sql = await systemSql();
    const result = await sql.query<{ now: Date }>("select now() as now");
    return Response.json({
      status: "ok",
      database: isLocalDatabase() ? "embedded-postgres" : "postgres",
      databaseTime: result.rows[0]?.now ?? null,
      checkedAt: new Date().toISOString(),
    });
  } catch (error) {
    return Response.json(
      { status: "error", message: (error as Error).message },
      { status: 503 },
    );
  }
}
