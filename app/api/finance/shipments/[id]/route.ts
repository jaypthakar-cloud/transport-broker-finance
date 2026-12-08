import { handleFinanceRequest, pathId, readJson } from "@/lib/finance/api";
import { getShipment, updateShipment } from "@/lib/finance/shipments";

export const dynamic = "force-dynamic";

/** Shipment detail: agreed amounts, balances, milestones and full payment history. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleFinanceRequest(request, async (ctx) => {
    const { id } = await params;
    return Response.json(await getShipment(ctx, pathId(id)));
  });
}

/**
 * PATCH /api/finance/shipments/:id
 * Body (at least one): status, goodsDescription, loadingLocation,
 * deliveryLocation, deliveryDate, notes, dealerFreightPaise, truckOwnerFreightPaise.
 * Agreed freight cannot be reduced below money already received/paid.
 * A freight change re-distributes open milestones; completed ones stay frozen.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleFinanceRequest(request, async (ctx) => {
    const { id } = await params;
    const body = await readJson(request);
    return Response.json(await updateShipment(ctx, pathId(id), body as never));
  });
}
