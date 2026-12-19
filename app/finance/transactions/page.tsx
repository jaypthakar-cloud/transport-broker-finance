import { cookies } from "next/headers";
import { requireContext } from "@/lib/auth/context";
import { listTransactionsPage } from "@/lib/finance/payments";
import { getLanguageFromCookie } from "@/lib/finance/translations";
import { localizedMetadata } from "@/lib/finance/metadata";
import {
  EmptyLine,
  PageHeader,
  StatusPill,
  W
} from "@/components/finance-ui";
import { money } from "@/lib/finance/amount";
import { Card } from "@/components/finance-ui";
import { L } from "@/components/t";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Transaction history", "लेनदेन इतिहास", "વ્યવહાર ઇતિહાસ");
}

function day(value: string, lang: "en" | "hi" | "gu"): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(lang === "hi" ? "hi-IN" : lang === "gu" ? "gu-IN" : "en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
export default async function TransactionsPage() {
  const ctx = await requireContext();
  const cookieStore = await cookies();
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  const body = await listTransactionsPage(ctx, { limit: 100 });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader titleKey="transactions_title" subKey="transactions_sub" />

      <Card className="overflow-hidden">
        {body.items.length === 0 ? (
          <div className="px-5">
            <EmptyLine k="empty_transactions" />
          </div>
        ) : (
          <>
            <table className="hidden w-full lg:table">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-left">
                  {["date", "party", "type", "shipment", "amount"].map((k) => (
                    <th key={k} className="px-5 py-3 text-base font-semibold text-[#64748B]">
                      <W k={k} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {body.items.map((t) => (
                  <tr key={t.id} className="border-b border-[#F1F5F9] last:border-0">
                    <td className="px-5 py-3 text-base text-[#334155]">{day(t.paymentDate, lang)}</td>
                    <td className="px-5 py-3 text-base font-semibold text-[#0F172A]">
                      {t.contactName}
                    </td>
                    <td className="px-5 py-3">
                      <StatusPill status={t.direction === "money_in" ? "received" : "paid"} />
                    </td>
                    <td className="px-5 py-3 text-base text-[#64748B]">
                      {t.shipmentReference || (
                        <L en="No trip" hi="कोई भाड़ा नहीं" gu="કોઈ ભાડું નહીં" />
                      )}
                    </td>
                    <td
                      className={`tabular px-5 py-3 text-base font-semibold ${
                        t.direction === "money_in" ? "text-[#047857]" : "text-[#B91C1C]"
                      }`}
                    >
                      ₹{money(t.amountPaise)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="divide-y divide-[#F1F5F9] px-5 lg:hidden">
              {body.items.map((t) => (
                <li key={t.id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="break-words text-base font-semibold text-[#0F172A]">
                      {t.contactName}
                    </p>
                    <p className="text-[15px] text-[#64748B]">
                      {day(t.paymentDate, lang)} · {t.shipmentReference || (
                        <L en="No trip" hi="कोई भाड़ा नहीं" gu="કોઈ ભાડું નહીં" />
                      )}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p
                      className={`tabular text-base font-bold ${
                        t.direction === "money_in" ? "text-[#047857]" : "text-[#B91C1C]"
                      }`}
                    >
                      ₹{money(t.amountPaise)}
                    </p>
                    <StatusPill status={t.direction === "money_in" ? "received" : "paid"} />
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}
