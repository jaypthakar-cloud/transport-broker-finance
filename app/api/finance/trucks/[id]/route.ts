import { handleFinanceRequest, pathId, readJson } from "@/lib/finance/api";
import { getTruck, updateTruck } from "@/lib/finance/trucks";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleFinanceRequest(request, async (ctx) => {
    const { id } = await params;
    return Response.json(await getTruck(ctx, pathId(id)));
  });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleFinanceRequest(request, async (ctx) => {
    const { id } = await params;
    const body = await readJson(request);
    return Response.json(await updateTruck(ctx, pathId(id), body as never));
  });
}
