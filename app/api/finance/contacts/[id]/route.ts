import { handleFinanceRequest, pathId, readJson } from "@/lib/finance/api";
import { getContact, updateContact } from "@/lib/finance/contacts";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleFinanceRequest(request, async (ctx) => {
    const { id } = await params;
    return Response.json(await getContact(ctx, pathId(id)));
  });
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleFinanceRequest(request, async (ctx) => {
    const { id } = await params;
    const body = await readJson(request);
    return Response.json(await updateContact(ctx, pathId(id), body as never));
  });
}
