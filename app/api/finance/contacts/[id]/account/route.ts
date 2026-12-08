import { handleFinanceRequest, pathId } from "@/lib/finance/api";
import { contactAccount } from "@/lib/finance/reports";

export const dynamic = "force-dynamic";

/** Complete account history: shipments on both sides, balances and payments. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleFinanceRequest(request, async (ctx) => {
    const { id } = await params;
    return Response.json(await contactAccount(ctx, pathId(id)));
  });
}
