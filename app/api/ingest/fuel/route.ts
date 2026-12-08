import { fuelIngestSchema } from "@/lib/validation";
import { ingestFuel, IngestAuthError } from "@/lib/services/ingest";

export const dynamic = "force-dynamic";

function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  if (!header.toLowerCase().startsWith("bearer ")) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

/**
 * POST /api/ingest/fuel
 * Fuel-level sensor ingestion. Accepts litres, percentage of tank, or both.
 */
export async function POST(request: Request) {
  const token = bearerToken(request);
  if (!token) {
    return Response.json({ error: "Missing sensor token. Send 'Authorization: Bearer <token>'." }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ error: "Body must be valid JSON." }, { status: 400 });
  }

  const parsed = fuelIngestSchema.safeParse(payload);
  if (!parsed.success) {
    return Response.json(
      {
        error: "Invalid payload",
        details: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
      },
      { status: 400 },
    );
  }

  try {
    const result = await ingestFuel(token, parsed.data.readings);
    return Response.json({ ok: true, ...result });
  } catch (error) {
    if (error instanceof IngestAuthError) {
      return Response.json({ error: error.message }, { status: 401 });
    }
    console.error("[ingest/fuel] failed", error);
    return Response.json({ error: "Ingestion failed." }, { status: 500 });
  }
}
