import { handleFinanceRequest, pageParams, query, readJson } from "@/lib/finance/api";
import { createContact, searchContactsPage } from "@/lib/finance/contacts";
import { PAGE_LIMITS } from "@/lib/finance/pagination";
import type { ContactRole } from "@/lib/finance/types";

export const dynamic = "force-dynamic";

/** GET /api/finance/contacts?q=shah&role=dealer&limit=25&offset=0 */
export async function GET(request: Request) {
  return handleFinanceRequest(request, async (ctx) => {
    const role = query(request, "role") as ContactRole | null;
    const page = pageParams(request, PAGE_LIMITS.contacts);
    return Response.json(
      await searchContactsPage(ctx, {
        q: query(request, "q") ?? undefined,
        role: role ?? undefined,
        ...page,
      }),
    );
  });
}

export async function POST(request: Request) {
  return handleFinanceRequest(request, async (ctx) => {
    const body = await readJson(request);
    return Response.json(await createContact(ctx, body as never), { status: 201 });
  });
}
