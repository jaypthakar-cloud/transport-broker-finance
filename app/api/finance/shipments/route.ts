import { handleFinanceRequest, pageParams, query, queryUuid, readJson } from "@/lib/finance/api";
import { createShipment, listShipmentsPage } from "@/lib/finance/shipments";
import { PAGE_LIMITS } from "@/lib/finance/pagination";
import type { ShipmentStatus } from "@/lib/finance/types";

export const dynamic = "force-dynamic";

/**
 * GET /api/finance/shipments?status=in_transit&contactId=<uuid>&q=SHP&limit=25&offset=0
 * Returns { items, total, limit, offset, hasMore }.
 */
export async function GET(request: Request) {
  return handleFinanceRequest(request, async (ctx) => {
    const page = pageParams(request, PAGE_LIMITS.shipments);
    return Response.json(
      await listShipmentsPage(ctx, {
        status: (query(request, "status") as ShipmentStatus | null) ?? undefined,
        contactId: queryUuid(request, "contactId"),
        q: query(request, "q") ?? undefined,
        ...page,
      }),
    );
  });
}

export async function POST(request: Request) {
  return handleFinanceRequest(request, async (ctx) => {
    const body = await readJson(request);
    return Response.json(await createShipment(ctx, body as never), { status: 201 });
  });
}
