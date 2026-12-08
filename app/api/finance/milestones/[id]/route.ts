import { handleFinanceRequest, pathId, readJson } from "@/lib/finance/api";
import { updateMilestone } from "@/lib/finance/shipments";

export const dynamic = "force-dynamic";

/** Rename, re-date or mark a payment milestone. Completed amounts are frozen. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleFinanceRequest(request, async (ctx) => {
    const { id } = await params;
    const body = await readJson(request);
    return Response.json(await updateMilestone(ctx, pathId(id), body as never));
  });
}
