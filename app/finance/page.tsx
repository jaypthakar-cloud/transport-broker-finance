import Link from "next/link";
import { redirect } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { dashboardSummary } from "@/lib/finance/reports";
import { UserFacingError } from "@/lib/services/errors";
import { Badge, EmptyState, Notice } from "@/components/ui";
import { MoneyCard } from "@/components/finance-money";
import { formatDate } from "@/lib/format";
import { formatMoney, statusLabel, statusTone } from "@/lib/finance/ui";

export const dynamic = "force-dynamic";
export const metadata = { title: "Home · Truck Broker Money" };

function waiting(count: number): string {
  if (count === 0) return "Nothing waiting";
  return count === 1 ? "1 shipment waiting" : `${count} shipments waiting`;
}

const ACTIONS = [
  { href: "/finance/shipments/new", label: "New shipment", hint: "Add a trip" },
  { href: "/finance/money", label: "Record money", hint: "Advance, received or paid" },
  { href: "/finance/owners", label: "Add truck owner", hint: "Owner details" },
  { href: "/finance/trucks", label: "Add truck", hint: "Number and owner" },
] as const;

export default async function FinanceHomePage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const ctx = await requireContext();
  const params = await searchParams;

  let summary: Awaited<ReturnType<typeof dashboardSummary>>;
  try {
    summary = await dashboardSummary(ctx);
  } catch (error) {
    // No finance profile yet: this is the normal first screen after signup.
    if (error instanceof UserFacingError) redirect("/finance/start");
    throw error;
  }

  const openShipments = summary.recentShipments.filter((row) => row.status !== "cancelled");

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">{summary.broker.businessName}</h1>
          <p className="mt-1 text-slate-600">Today&apos;s money in one place.</p>
        </div>
        <Link href="/finance/summary" className="text-base font-semibold text-blue-700 underline">
          Full summary
        </Link>
      </div>

      {params?.ok ? (
        <div className="mt-4">
          <Notice tone="green">{params.ok}</Notice>
        </div>
      ) : null}
      {params?.error ? (
        <div className="mt-4">
          <Notice tone="red">{params.error}</Notice>
        </div>
      ) : null}

      <section aria-label="Money" className="mt-5 grid grid-cols-2 gap-3">
        <MoneyCard
          tone="receive"
          amountPaise={summary.totals.receivablePaise}
          hint={waiting(summary.counts.receivablesPending)}
          href="/finance/summary"
        />
        <MoneyCard
          tone="pay"
          amountPaise={summary.totals.payablePaise}
          hint={waiting(summary.counts.payablesPending)}
          href="/finance/summary"
        />
        <MoneyCard
          tone="received"
          amountPaise={summary.recentPayments.receivedPaise}
          hint="Last 30 days, from dealers"
        />
        <MoneyCard
          tone="paid"
          amountPaise={summary.recentPayments.paidPaise}
          hint="Last 30 days, to truck owners"
        />
      </section>

      <section aria-label="Quick actions" className="mt-6">
        <h2 className="text-base font-semibold text-slate-800">What do you want to do?</h2>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {ACTIONS.map((action) => (
            <Link
              key={action.href}
              href={action.href}
              className="flex min-h-[72px] items-center justify-between gap-3 rounded-2xl border-2 border-slate-200 bg-white px-4 py-3 shadow-sm hover:border-blue-300 hover:bg-blue-50"
            >
              <span>
                <span className="block text-lg font-semibold text-slate-900">{action.label}</span>
                <span className="block text-sm text-slate-500">{action.hint}</span>
              </span>
              <span aria-hidden className="text-2xl text-blue-600">
                ›
              </span>
            </Link>
          ))}
        </div>
      </section>

      <section aria-label="Open shipments" className="mt-7">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-semibold text-slate-800">Shipments</h2>
          <Link href="/finance/shipments" className="text-base font-semibold text-blue-700 underline">
            See all
          </Link>
        </div>

        {openShipments.length === 0 ? (
          <div className="mt-3">
            <EmptyState
              title="No shipments yet"
              description="Start with a new shipment. Enter the freight, then record an advance if you paid the truck owner."
              action={
                <Link
                  href="/finance/shipments/new"
                  className="inline-flex min-h-12 items-center rounded-xl bg-blue-700 px-5 text-base font-semibold text-white"
                >
                  New shipment
                </Link>
              }
            />
          </div>
        ) : (
          <ul className="mt-3 space-y-3">
            {openShipments.map((shipment) => (
              <li key={shipment.id}>
                <Link
                  href="/finance/shipments"
                  className="block rounded-2xl border-2 border-slate-200 bg-white p-4 shadow-sm hover:border-blue-300"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-base font-semibold text-slate-900">
                      {shipment.referenceNumber}
                    </span>
                    <Badge tone={statusTone(shipment.status)}>{statusLabel(shipment.status)}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    {shipment.dealerName} · {formatDate(shipment.shipmentDate)}
                  </p>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <p className="text-sm text-slate-600">
                      <span className="block">To receive</span>
                      <span className="tabular block text-lg font-semibold text-blue-700">
                        {formatMoney(shipment.dealerOutstandingPaise)}
                      </span>
                    </p>
                    <p className="text-sm text-slate-600">
                      <span className="block">To pay</span>
                      <span className="tabular block text-lg font-semibold text-red-700">
                        {formatMoney(shipment.truckOwnerOutstandingPaise)}
                      </span>
                    </p>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
