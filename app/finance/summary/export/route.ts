import { cookies } from "next/headers";
import { getAppContext } from "@/lib/auth/context";
import { todayIso } from "@/lib/format";
import { getLanguageFromCookie, type Language } from "@/lib/finance/translations";
import { monthSummaryData } from "@/lib/finance/summary-month";
import { summaryToCsv } from "@/lib/finance/export-format";
import { summaryPdf } from "@/lib/finance/summary-pdf";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function monthLabel(lang: Language, isoDate: string): string {
  const [year, month] = isoDate.split("-").map(Number);
  const locale = lang === "hi" ? "hi-IN" : lang === "gu" ? "gu-IN" : "en-IN";
  return new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, month - 1, 15)));
}

/** GET /finance/summary/export?format=csv|pdf */
export async function GET(request: Request) {
  const ctx = await getAppContext();
  if (!ctx) {
    return Response.redirect(new URL("/login", request.url), 302);
  }

  const url = new URL(request.url);
  const format = url.searchParams.get("format") === "pdf" ? "pdf" : "csv";
  const cookieStore = await cookies();
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  const stamp = todayIso();

  const data = await monthSummaryData(ctx);
  data.monthLabel = monthLabel(lang, stamp);

  if (format === "pdf") {
    const pdf = await summaryPdf(data, lang, ctx.orgName);
    return new Response(new Uint8Array(pdf), {
      headers: {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="summary-${stamp}.pdf"`,
        "content-length": String(pdf.length),
        "cache-control": "no-store",
      },
    });
  }

  const csv = summaryToCsv(data, lang, ctx.orgName);
  return new Response(`\uFEFF${csv}`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="summary-${stamp}.csv"`,
      "cache-control": "no-store",
    },
  });
}
