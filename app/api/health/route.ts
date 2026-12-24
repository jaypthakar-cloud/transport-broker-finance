import { isLocalDatabase, systemSql } from "@/lib/db/connection";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const sql = await systemSql();
    await sql.query("select 1");
    return Response.json({
      status: "ok",
      database: isLocalDatabase() ? "local" : "postgres",
    });
  } catch (error) {
    return Response.json(
      { status: "error" },
      { status: 503 },
    );
  }
}
