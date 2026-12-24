import { requireContext } from "@/lib/auth/context";
import { outstandingPayables, outstandingReceivables, ownerBalances } from "@/lib/finance/reports";
import { FlashNotice } from "@/app/finance/flash-notice";
import { Card, EmptyLine, PageHeader, W, SummaryCard } from "@/components/finance-ui";
import { money, signedMoney, tripProfitPaise } from "@/lib/finance/amount";
import { L } from "@/components/t";
import { localizedMetadata } from "@/lib/finance/metadata";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Financial summary", "पूरा हिसाब", "સંપૂર્ણ હિસાબ");
}

export default async function SummaryPage() {
  const ctx = await requireContext();
  const [receivables, payables, owners] = await Promise.all([
    outstandingReceivables(ctx),
    outstandingPayables(ctx),
    ownerBalances(ctx),
  ]);

  const receivablePaise = receivables.reduce((sum, row) => sum + row.outstandingPaise, 0);
  const payablePaise = payables.reduce((sum, row) => sum + row.outstandingPaise, 0);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader titleKey="nav_summary" subKey="summary_sub" />

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <a
          href="/finance/summary/export?format=csv"
          className="inline-flex min-h-[60px] w-full items-center justify-center rounded-xl bg-[#1D4ED8] px-5 text-lg font-bold text-white shadow-sm hover:bg-[#1E40AF] active:bg-[#1E3A8A]"
        >
          <W k="download_excel" />
        </a>
        <a
          href="/finance/summary/export?format=pdf"
          className="inline-flex min-h-[60px] w-full items-center justify-center rounded-xl bg-[#047857] px-5 text-lg font-bold text-white shadow-sm hover:bg-[#065F46] active:bg-[#064E3B]"
        >
          <W k="download_pdf" />
        </a>
      </section>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryCard
          labelKey="to_receive"
          value={`₹${money(receivablePaise)}`}
          hint={<W k="owed_to_you" />}
          icon="arrowDown"
          tone="green"
        />
        <SummaryCard
          labelKey="to_pay"
          value={`₹${money(payablePaise)}`}
          hint={<W k="you_owe" />}
          icon="arrowUp"
          tone="red"
        />
        <SummaryCard
          labelKey="outstanding_balance"
          value={signedMoney(receivablePaise - payablePaise)}
          hint={<W k="receivable_minus_payable" />}
          icon="chart"
          tone="navy"
        />
      </section>

      <Card className="overflow-hidden">
        <h2 className="border-b border-[#E2E8F0] px-4 py-3 text-xl font-bold text-[#0F172A] sm:px-5">
          <L en="By truck owner" hi="ट्रक मालिक के अनुसार" gu="ટ્રક માલિક મુજબ" />
        </h2>
        {owners.length === 0 ? (
          <div className="px-5">
            <EmptyLine k="empty_owners" />
          </div>
        ) : (
          <ul className="divide-y divide-[#F1F5F9] px-4 sm:px-5">
            {owners.map((owner) => (
              <li key={owner.id} className="flex items-start justify-between gap-3 py-3">
                <p className="min-w-0 break-words text-base font-semibold text-[#0F172A]">
                  {owner.name}
                </p>
                <p className="tabular shrink-0 text-[15px] text-[#64748B]">
                  <span className="font-semibold text-[#047857]">
                    ₹{money(owner.receivablePaise)}
                  </span>{" "}
                  ·{" "}
                  <span className="font-semibold text-[#B91C1C]">
                    ₹{money(owner.payablePaise)}
                  </span>
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="overflow-hidden">
        <h2 className="border-b border-[#E2E8F0] px-4 py-3 text-xl font-bold text-[#0F172A] sm:px-5">
          <L en="By shipment" hi="भाड़े के अनुसार" gu="ભાડા મુજબ" />
        </h2>
        {receivables.length === 0 && payables.length === 0 ? (
          <div className="px-5">
            <EmptyLine k="empty_pending" />
          </div>
        ) : (
          <ul className="divide-y divide-[#F1F5F9] px-4 sm:px-5">
            {receivables.map((row) => {
              const profit = tripProfitPaise(row);
              return (
                <li key={`r-${row.shipmentId}`} className="flex items-start justify-between gap-3 py-3">
                  <span className="min-w-0 break-words text-base text-[#0F172A]">
                    {row.referenceNumber} · {row.contactName}
                    {row.dieselPaise != null ? (
                      <span className="block text-[15px] text-[#64748B]">
                        <W k="diesel_word" /> ₹{money(row.dieselPaise)}
                      </span>
                    ) : null}
                    {profit != null ? (
                      <span
                        className={`block text-[15px] font-semibold ${
                          profit < 0 ? "text-[#B91C1C]" : "text-[#047857]"
                        }`}
                      >
                        <W k="trip_profit" /> {signedMoney(profit)}
                      </span>
                    ) : null}
                  </span>
                  <span className="tabular shrink-0 text-base font-semibold text-[#047857]">
                    ₹{money(row.outstandingPaise)}
                  </span>
                </li>
              );
            })}
            {payables.map((row) => {
              const profit = tripProfitPaise(row);
              return (
                <li key={`p-${row.shipmentId}`} className="flex items-start justify-between gap-3 py-3">
                  <span className="min-w-0 break-words text-base text-[#0F172A]">
                    {row.referenceNumber} · {row.contactName}
                    {row.dieselPaise != null ? (
                      <span className="block text-[15px] text-[#64748B]">
                        <W k="diesel_word" /> ₹{money(row.dieselPaise)}
                      </span>
                    ) : null}
                    {profit != null ? (
                      <span
                        className={`block text-[15px] font-semibold ${
                          profit < 0 ? "text-[#B91C1C]" : "text-[#047857]"
                        }`}
                      >
                        <W k="trip_profit" /> {signedMoney(profit)}
                      </span>
                    ) : null}
                  </span>
                  <span className="tabular shrink-0 text-base font-semibold text-[#B91C1C]">
                    ₹{money(row.outstandingPaise)}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <FlashNotice />
    </div>
  );
}
