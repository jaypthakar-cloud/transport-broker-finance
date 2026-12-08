import { handleFinanceRequest, readJson } from "@/lib/finance/api";
import { getBroker, registerBroker } from "@/lib/finance/brokers";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleFinanceRequest(request, async (ctx) => Response.json(await getBroker(ctx)));
}

/** Create or update the business profile. Call once after signup. */
export async function PUT(request: Request) {
  return handleFinanceRequest(request, async (ctx) => {
    const body = await readJson(request);
    return Response.json(await registerBroker(ctx, body as never));
  });
}
