import { handleFinanceRequest, readJson } from "@/lib/finance/api";
import { importContactsCsv } from "@/lib/finance/csv";
import { ForbiddenError, UserFacingError } from "@/lib/services/errors";

export const dynamic = "force-dynamic";

/**
 * POST /api/finance/contacts/import
 * Body: { "csv": "name,phone,company,address,roles\n...", "dryRun": true }
 * dryRun defaults to true. Nothing is written until the caller sends false.
 */
export async function POST(request: Request) {
  return handleFinanceRequest(request, async (ctx) => {
    const body = (await readJson(request)) as { csv?: unknown; dryRun?: unknown };
    if (typeof body.csv !== "string" || body.csv.trim() === "") {
      throw new UserFacingError("Send the CSV file contents in the `csv` field.");
    }
    try {
      return Response.json(
        await importContactsCsv(ctx, body.csv, { dryRun: body.dryRun !== false }),
      );
    } catch (error) {
      if (error instanceof ForbiddenError) throw error;
      if (error instanceof Error && !(error as { code?: string }).code) {
        throw new UserFacingError(error.message);
      }
      throw error;
    }
  });
}
