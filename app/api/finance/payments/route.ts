import { handleFinanceRequest, pageParams, query, queryUuid, readJson } from "@/lib/finance/api";
import { listTransactionsPage, recordPayment } from "@/lib/finance/payments";
import { PAGE_LIMITS } from "@/lib/finance/pagination";
import type { PaymentDirection } from "@/lib/finance/types";
import { UserFacingError } from "@/lib/services/errors";
import { z } from "zod";

export const dynamic = "force-dynamic";

/**
 * GET /api/finance/payments?shipmentId=<uuid>&contactId=<uuid>&direction=money_in&limit=50&offset=0
 * Returns { items, total, limit, offset, hasMore }.
 */
export async function GET(request: Request) {
  return handleFinanceRequest(request, async (ctx) => {
    const rawDirection = query(request, "direction");
    const direction = rawDirection
      ? z.enum(["money_in", "money_out"]).parse(rawDirection)
      : undefined;
    const page = pageParams(request, PAGE_LIMITS.payments);
    return Response.json(
      await listTransactionsPage(ctx, {
        shipmentId: queryUuid(request, "shipmentId"),
        contactId: queryUuid(request, "contactId"),
        direction: direction as PaymentDirection | undefined,
        ...page,
      }),
    );
  });
}

/**
 * POST /api/finance/payments
 * Header: Idempotency-Key: <unique value from the client> (or body.idempotencyKey)
 * Body: { shipmentId, direction: "money_in" | "money_out", amountPaise, paymentDate?, notes? }
 */
export async function POST(request: Request) {
  return handleFinanceRequest(request, async (ctx) => {
    const body = (await readJson(request)) as Record<string, unknown>;
    const key = request.headers.get("idempotency-key") ?? body.idempotencyKey;
    if (typeof key !== "string" || key.trim() === "") {
      throw new UserFacingError("Send an Idempotency-Key header so a double tap cannot record two payments.");
    }
    const result = await recordPayment(ctx, { ...body, idempotencyKey: key } as never);
    return Response.json(result, { status: result.duplicate ? 200 : 201 });
  });
}
