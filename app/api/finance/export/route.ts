import { csvResponse, handleFinanceRequest, query, queryUuid } from "@/lib/finance/api";
import { outstanding } from "@/lib/finance/reports";
import { outstandingToCsv, transactionsToCsv } from "@/lib/finance/csv";
import { listTransactions } from "@/lib/finance/payments";

export const dynamic = "force-dynamic";

/**
 * GET /api/finance/export?type=outstanding_receive|outstanding_pay|transactions
 * Excel opens the file directly; amounts are integer paise.
 */
export async function GET(request: Request) {
  return handleFinanceRequest(request, async (ctx) => {
    const type = query(request, "type") ?? "outstanding_receive";
    const stamp = new Date().toISOString().slice(0, 10);
    const contactId = queryUuid(request, "contactId");

    if (type === "transactions") {
      const rows = await listTransactions(ctx, {
        shipmentId: queryUuid(request, "shipmentId"),
        contactId,
        limit: 500,
      });
      return csvResponse(`transactions-${stamp}.csv`, transactionsToCsv(rows));
    }

    const side = type === "outstanding_pay" ? "pay" : "receive";
    const rows = await outstanding(ctx, side, {
      contactId,
      sort: "oldest",
      limit: 500,
    });
    const filename = side === "receive" ? "money-to-receive" : "money-to-pay";
    return csvResponse(`${filename}-${stamp}.csv`, outstandingToCsv(rows, side));
  });
}
