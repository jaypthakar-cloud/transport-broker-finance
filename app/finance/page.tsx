import Link from "next/link";
import { cookies } from "next/headers";
import { requireContext } from "@/lib/auth/context";
import { getLanguageFromCookie } from "@/lib/finance/translations";
import { localizedMetadata } from "@/lib/finance/metadata";
import { FlashNotice } from "@/app/finance/flash-notice";
import { dashboardData } from "@/lib/finance/dashboard";
import { Icon } from "@/components/icon";
import { L } from "@/components/t";
import {
  Card,
  EmptyLine,
  MoneyOrSettled,
  PageHeader,
  SectionCard,
  StatusPill,
  SummaryCard,
  W
} from "@/components/finance-ui";
import { btnPrimary, btnSecondary } from "@/lib/finance/ui-classes";
import { money, signedMoney } from "@/lib/finance/amount";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Dashboard", "डैशबोर्ड", "ડેશબોર્ડ");
}

function shortDate(value: string, lang: "en" | "hi" | "gu"): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(lang === "hi" ? "hi-IN" : lang === "gu" ? "gu-IN" : "en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
  });
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const ctx = await requireContext();
  const params = await searchParams;
  const cookieStore = await cookies();
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  const data = await dashboardData(ctx);
  const hasTrips = data.hasShipments;
  const net = data.receivablePaise - data.payablePaise;

  return (
    <div className="flex flex-col gap-6">
      <FlashNotice ok={params.ok} error={params.error} />
      <PageHeader
        titleKey="dashboard_title"
        subKey="dashboard_sub"
        actions={
          <>
            <Link href="/finance/money" className={btnSecondary}>
              <Icon name="money" size={18} />
              <W k="record_payment" />
            </Link>
            <Link href="/finance/shipments/new" className={btnPrimary}>
              <Icon name="plus" size={18} />
              <W k="new_shipment" />
            </Link>
          </>
        }
      />

      {/* Five numbers, each fact once */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <SummaryCard
          labelKey="money_received"
          value={`₹${money(data.receivedPaise)}`}
          hint={
            <>
              <W k="this_month" /> · {data.receivedCount}{" "}
              <W k={data.receivedCount === 1 ? "payment_one" : "payments_word"} />
            </>
          }
          icon="arrowDown"
          tone="green"
        />
        <SummaryCard
          labelKey="money_paid"
          value={`₹${money(data.paidPaise)}`}
          hint={
            <>
              <W k="this_month" /> · {data.paidCount}{" "}
              <W k={data.paidCount === 1 ? "payment_one" : "payments_word"} />
            </>
          }
          icon="arrowUp"
          tone="red"
        />
        <SummaryCard
          labelKey="pending_receivables"
          value={`₹${money(data.receivablePaise)}`}
          hint={
            <>
              {data.receivableCustomers}{" "}
              <W k={data.receivableCustomers === 1 ? "customer_one" : "customers"} />
            </>
          }
          icon="document"
          tone="green"
        />
        <SummaryCard
          labelKey="pending_payables"
          value={`₹${money(data.payablePaise)}`}
          hint={
            <>
              {data.payableOwners}{" "}
              <W k={data.payableOwners === 1 ? "owner_one" : "owners_word"} />
            </>
          }
          icon="document"
          tone="red"
        />
        <SummaryCard
          labelKey="net_position"
          value={signedMoney(net)}
          hint={<W k="net_hint" />}
          icon="chart"
          tone={net < 0 ? "red" : "green"}
        />
      </section>

      <Card className="px-5 py-4">
        <p className="text-base font-medium text-[#64748B]">
          <W k="diesel_this_month" />
        </p>
        <p className="tabular mt-1 text-[28px] font-bold leading-tight text-[#0F172A]">
          ₹{money(data.dieselMonthPaise)}
        </p>
      </Card>

      {/* Transactions and the work still open */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <SectionCard
          titleKey="recent_transactions"
          padded={false}
          className="lg:col-span-2 lg:self-start"
          action={
            <Link href="/finance/transactions" className="text-base font-semibold text-[#1D4ED8]">
              <W k="view_all" />
            </Link>
          }
        >
          {data.transactions.length === 0 ? (
            <div className="px-5">
              <EmptyLine k="empty_transactions" />
            </div>
          ) : (
            <>
              {/* Desktop table */}
              <table className="hidden w-full lg:table">
                <thead>
                  <tr className="border-b border-[#E2E8F0] text-left">
                    {["date", "party", "type", "reference", "amount"].map((k) => (
                      <th key={k} className="px-5 py-3 text-base font-semibold text-[#64748B]">
                        <W k={k} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.transactions.map((t) => (
                    <tr key={t.id} className="border-b border-[#F1F5F9] last:border-0">
                      <td className="px-5 py-3 text-base text-[#334155]">{shortDate(t.date, lang)}</td>
                      <td className="px-5 py-3 text-base font-semibold text-[#0F172A]">
                        {t.party}
                      </td>
                      <td className="px-5 py-3">
                        <StatusPill status={t.direction === "money_in" ? "received" : "paid"} />
                      </td>
                      <td className="px-5 py-3 text-base text-[#64748B]">{t.reference ?? ""}</td>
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

              {/* Phone rows */}
              <ul className="divide-y divide-[#F1F5F9] px-5 lg:hidden">
                {data.transactions.map((t) => (
                  <li key={t.id} className="flex items-start justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="break-words text-base font-semibold text-[#0F172A]">{t.party}</p>
                      <p className="text-[15px] text-[#64748B]">
                        {shortDate(t.date, lang)} · {t.reference ?? ""}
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
        </SectionCard>

        <SectionCard
          titleKey="pending_activities"
          action={
            <span className="rounded-full bg-[#F1F5F9] px-3 py-1 text-base font-semibold text-[#475569]">
              {data.collect.length + data.pay.length} <W k="open_word" />
            </span>
          }
        >
          {data.collect.length === 0 && data.pay.length === 0 ? (
            <EmptyLine k="empty_pending" />
          ) : (
            <ul className="flex flex-col divide-y divide-[#F1F5F9]">
              {data.collect.map((item) => (
                <li key={`c-${item.id}`} className="flex items-start gap-3 py-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#D1FAE5] text-[#047857]">
                    <Icon name="arrowDown" size={18} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-base font-semibold text-[#0F172A]">
                      <W k="collect_from" /> {item.name}
                    </p>
                    <p className="text-base text-[#64748B]">
                      ₹{money(item.amountPaise)} · {item.reference}
                    </p>
                    <Link
                      href="/finance/money"
                      className={`${btnSecondary} mt-2 min-h-[40px] text-[15px]`}
                    >
                      <W k="record_receipt" />
                    </Link>
                  </div>
                </li>
              ))}
              {data.pay.map((item) => (
                <li key={`p-${item.id}`} className="flex items-start gap-3 py-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#FEE2E2] text-[#B91C1C]">
                    <Icon name="arrowUp" size={18} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-base font-semibold text-[#0F172A]">
                      <W k="pay_to" /> {item.name}
                    </p>
                    <p className="text-base text-[#64748B]">
                      ₹{money(item.amountPaise)} · {item.reference}
                    </p>
                    <Link
                      href="/finance/money"
                      className={`${btnSecondary} mt-2 min-h-[40px] text-[15px]`}
                    >
                      <W k="record_payment" />
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </section>

      {/* Recent shipments */}
      <SectionCard
        titleKey="recent_shipments"
        padded={false}
        action={
          <Link href="/finance/shipments" className="text-base font-semibold text-[#1D4ED8]">
            <W k="view_all_shipments" />
          </Link>
        }
      >
        {data.shipments.length === 0 ? (
          <div className="px-5">
            <EmptyLine k="empty_shipments" />
          </div>
        ) : (
          <>
            <table className="hidden w-full lg:table">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-left">
                  {["shipment", "route", "customer_owner", "status", "to_receive", "to_pay"].map(
                    (k) => (
                      <th key={k} className="px-5 py-3 text-base font-semibold text-[#64748B]">
                        <W k={k} />
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {data.shipments.map((s) => (
                  <tr key={s.id} className="border-b border-[#F1F5F9] last:border-0">
                    <td className="px-5 py-3">
                      <p className="text-base font-semibold text-[#0F172A]">{s.referenceNumber}</p>
                      <p className="text-[15px] text-[#64748B]">{shortDate(s.date, lang)}</p>
                      {s.dieselPaise != null ? (
                        <p className="text-[15px] text-[#64748B]">
                          <W k="diesel_word" /> ₹{money(s.dieselPaise)}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-5 py-3 text-base text-[#334155]">
                      {s.from && s.to ? (
                        <span className="inline-flex items-center gap-1">
                          {s.from}
                          <Icon name="arrowRight" size={16} className="text-[#94A3B8]" />
                          {s.to}
                        </span>
                      ) : (
                        <span className="text-[#94A3B8]">—</span>
                      )}
                    </td>
                    <td className="px-5 py-3 text-base text-[#334155]">
                      {s.customer} · {s.owner}
                    </td>
                    <td className="px-5 py-3">
                      <StatusPill status={s.status} />
                    </td>
                    <td className="px-5 py-3">
                      <MoneyOrSettled paise={s.dealerOutstandingPaise} tone="receive" />
                    </td>
                    <td className="px-5 py-3">
                      <MoneyOrSettled paise={s.ownerOutstandingPaise} tone="pay" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="divide-y divide-[#F1F5F9] px-5 lg:hidden">
              {data.shipments.map((s) => (
                <li key={s.id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-base font-bold text-[#0F172A]">{s.referenceNumber}</p>
                      <p className="text-[15px] text-[#64748B]">{shortDate(s.date, lang)}</p>
                      {s.dieselPaise != null ? (
                        <p className="text-[15px] font-semibold text-[#334155]">
                          <W k="diesel_word" /> ₹{money(s.dieselPaise)}
                        </p>
                      ) : null}
                    </div>
                    <StatusPill status={s.status} />
                  </div>
                  <p className="mt-1 break-words text-base text-[#334155]">
                    {s.from && s.to ? `${s.from} → ${s.to}` : ""}
                  </p>
                  <p className="break-words text-[15px] text-[#64748B]">
                    {s.customer} · {s.owner}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
                    <p className="text-[15px] text-[#64748B]">
                      <W k="to_receive" />{" "}
                      <MoneyOrSettled paise={s.dealerOutstandingPaise} tone="receive" />
                    </p>
                    <p className="text-[15px] text-[#64748B]">
                      <W k="to_pay" />{" "}
                      <MoneyOrSettled paise={s.ownerOutstandingPaise} tone="pay" />
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </SectionCard>

      <Card className="px-5 py-4">
        <p className="text-base text-[#64748B]">
          <L
            en={`${data.openShipments} ${data.openShipments === 1 ? "shipment is" : "shipments are"} still open.`}
            hi={`${data.openShipments} भाड़े अभी चालू हैं।`}
            gu={`${data.openShipments} ભાડાં હજી ચાલુ છે.`}
          />
        </p>
      </Card>
      {/* First use: three steps. Gone after the first trip. */}
      {hasTrips ? null : (
        <section className="rounded-2xl border-2 border-blue-300 bg-white px-4 py-4">
          <h2 className="text-xl font-bold text-[#0F172A]">
            <L en="Start here" hi="यहाँ से शुरू करें" gu="અહીંથી શરૂ કરો" />
          </h2>
          <p className="mt-1 text-base text-[#64748B]">
            <L
              en="Three steps. Then your money is on this screen."
              hi="तीन कदम। फिर आपका पैसा इस स्क्रीन पर आ जाएगा।"
              gu="ત્રણ પગલાં. પછી તમારા પૈસા આ સ્ક્રીન પર આવશે."
            />
          </p>
          <ol className="mt-3 flex flex-col gap-3">
            <li>
              <Link
                href="/finance/owners"
                className="flex min-h-[64px] items-center gap-3 rounded-xl bg-[#1D4ED8] px-5 text-lg font-bold text-white"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#1D4ED8]">1</span>
                <L en="Add your truck owner" hi="अपना ट्रक मालिक जोड़ें" gu="તમારો ટ્રક માલિક ઉમેરો" />
              </Link>
            </li>
            <li>
              <Link
                href="/finance/shipments/new"
                className="flex min-h-[64px] items-center gap-3 rounded-xl bg-[#1D4ED8] px-5 text-lg font-bold text-white"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#1D4ED8]">2</span>
                <L en="Add your first trip" hi="अपना पहला भाड़ा जोड़ें" gu="તમારું પહેલું ભાડું ઉમેરો" />
              </Link>
            </li>
            <li>
              <Link
                href="/finance/money"
                className="flex min-h-[64px] items-center gap-3 rounded-xl bg-[#1D4ED8] px-5 text-lg font-bold text-white"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white text-[#1D4ED8]">3</span>
                <L en="Record the money you got" hi="मिला हुआ पैसा दर्ज करें" gu="મળેલા પૈસા નોંધો" />
              </Link>
            </li>
          </ol>
        </section>
      )}

    </div>
  );
}
