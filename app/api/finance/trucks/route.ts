import { handleFinanceRequest, query, queryInt, queryUuid, readJson } from "@/lib/finance/api";
import { createTruck, searchTrucks } from "@/lib/finance/trucks";

export const dynamic = "force-dynamic";

/** GET /api/finance/trucks?q=gj01&ownerContactId=<uuid> */
export async function GET(request: Request) {
  return handleFinanceRequest(request, async (ctx) =>
    Response.json(
      await searchTrucks(ctx, {
        q: query(request, "q") ?? undefined,
        ownerContactId: queryUuid(request, "ownerContactId"),
        limit: queryInt(request, "limit"),
      }),
    ),
  );
}

export async function POST(request: Request) {
  return handleFinanceRequest(request, async (ctx) => {
    const body = await readJson(request);
    return Response.json(await createTruck(ctx, body as never), { status: 201 });
  });
}
