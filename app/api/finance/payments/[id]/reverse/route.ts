import { handleFinanceRequest, pathId, readJson } from "@/lib/finance/api";
import { reverseTransaction } from "@/lib/finance/payments";

export const dynamic = "force-dynamic";

/** POST /api/finance/payments/:id/reverse  body: { reason } */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return handleFinanceRequest(request, async (ctx) => {
    const { id } = await params;
    const body = (await readJson(request)) as { reason?: string };
    return Response.json(
      await reverseTransaction(ctx, pathId(id), { reason: String(body.reason ?? "") }),
      { status: 201 },
    );
  });
}
