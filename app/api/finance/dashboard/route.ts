import { handleFinanceRequest } from "@/lib/finance/api";
import { dashboardSummary } from "@/lib/finance/reports";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return handleFinanceRequest(request, async (ctx) => Response.json(await dashboardSummary(ctx)));
}
