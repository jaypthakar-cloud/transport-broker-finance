import { handleFinanceRequest, query, queryInt, queryUuid } from "@/lib/finance/api";
import { outstanding } from "@/lib/finance/reports";
import type { OutstandingOptions } from "@/lib/finance/reports";

export const dynamic = "force-dynamic";

/**
 * GET /api/finance/outstanding?side=receive|pay&contactId=&sort=oldest|newest|amount_desc|amount_asc
 * "receive" = money to receive from dealers. "pay" = money to pay truck owners.
 */
export async function GET(request: Request) {
  return handleFinanceRequest(request, async (ctx) => {
    const side = query(request, "side") === "pay" ? "pay" : "receive";
    const sort = query(request, "sort") as OutstandingOptions["sort"];
    return Response.json(
      await outstanding(ctx, side, {
        contactId: queryUuid(request, "contactId"),
        minAmountPaise: queryInt(request, "minAmountPaise"),
        sort: sort ?? "oldest",
        limit: queryInt(request, "limit"),
      }),
    );
  });
}
