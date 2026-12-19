import Link from "next/link";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { requireContext } from "@/lib/auth/context";
import { contactAccount } from "@/lib/finance/reports";
import { formatDate } from "@/lib/format";
import { formatMoney } from "@/lib/finance/ui";
import { createTranslator, getLanguageFromCookie } from "@/lib/finance/translations";
import { localizedMetadata } from "@/lib/finance/metadata";
import { NotFoundError } from "@/lib/services/errors";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Person", "व्यक्ति", "વ્યક્તિ");
}

export default async function PersonPage({
  params,
}: {
  params: Promise<{ contactId: string }>;
}) {
  const [{ contactId }, cookieStore, ctx] = await Promise.all([params, cookies(), requireContext()]);
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  const { t } = createTranslator(lang);
  let account;
  try {
    account = await contactAccount(ctx, contactId);
  } catch (error) {
    if (error instanceof NotFoundError) notFound();
    throw error;
  }

  const isCustomer = account.contact.roles.includes("dealer");
  const isTruckOwner = account.contact.roles.includes("truck_owner");
  const paymentDirection =
    isTruckOwner && (!isCustomer || account.totals.receivablePaise === 0)
      ? "money_out"
      : "money_in";
  const paymentHref = `/finance/money?contactId=${encodeURIComponent(contactId)}&direction=${paymentDirection}`;

  return (
    <div className="space-y-7 text-lg">
      <header>
        <Link href="/finance" className="inline-flex min-h-12 items-center text-lg font-semibold text-blue-800 underline">
          {t("back_to_home")}
        </Link>
        <h1 className="mt-3 text-3xl font-bold text-slate-950 sm:text-4xl">{account.contact.name}</h1>
        <p className="mt-1 text-lg text-slate-700">{account.contact.phone}</p>
      </header>

      <section aria-label={t("person_total")} className="grid gap-4 sm:grid-cols-2">
        {isCustomer ? (
          <article className="rounded-2xl border-2 border-emerald-500 bg-emerald-50 p-5">
            <h2 className="text-2xl font-bold text-emerald-900">{t("you_will_get")}</h2>
            <p className="tabular mt-2 text-4xl font-extrabold text-emerald-800">
              {formatMoney(account.totals.receivablePaise)}
            </p>
          </article>
        ) : null}
        {isTruckOwner ? (
          <article className="rounded-2xl border-2 border-red-500 bg-red-50 p-5">
            <h2 className="text-2xl font-bold text-red-900">{t("you_will_pay")}</h2>
            <p className="tabular mt-2 text-4xl font-extrabold text-red-800">
              {formatMoney(account.totals.payablePaise)}
            </p>
          </article>
        ) : null}
      </section>

      {ctx.canWrite ? (
        <Link
          href={paymentHref}
          className="flex min-h-16 w-full items-center justify-center rounded-2xl bg-blue-700 px-6 py-4 text-xl font-bold text-white shadow-sm hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-300"
        >
          {t("add_payment")}
        </Link>
      ) : null}

      <section aria-label={t("trip_history")}>
        <h2 className="text-2xl font-bold text-slate-950">{t("trip_history")}</h2>
        {account.shipments.length === 0 ? (
          <p className="mt-3 rounded-2xl border-2 border-dashed border-slate-300 bg-white p-5 text-lg text-slate-700">
            {t("no_trip_entries")}
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {account.shipments.map((shipment) => (
              <li key={shipment.id} className="rounded-2xl border-2 border-slate-300 bg-white p-5">
                <p className="text-lg font-semibold text-slate-950">
                  {t("shipment")} {shipment.referenceNumber} · {formatDate(shipment.shipmentDate, lang)}
                </p>
                {shipment.asDealer ? (
                  <p className="mt-2 text-lg text-emerald-900">
                    {t("you_will_get")}: {formatMoney(shipment.balance.dealerOutstandingPaise)} {t("remaining")}
                  </p>
                ) : null}
                {shipment.asTruckOwner ? (
                  <p className="mt-2 text-lg text-red-900">
                    {t("you_will_pay")}: {formatMoney(shipment.balance.truckOwnerOutstandingPaise)} {t("remaining")}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-label={t("payment_history")}>
        <h2 className="text-2xl font-bold text-slate-950">{t("payment_history")}</h2>
        {account.transactions.length === 0 ? (
          <p className="mt-3 rounded-2xl border-2 border-dashed border-slate-300 bg-white p-5 text-lg text-slate-700">
            {t("no_payment_entries")}
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {account.transactions.map((transaction) => {
              const incoming = transaction.direction === "money_in";
              const amountClass = incoming ? "text-emerald-900" : "text-red-900";
              return (
                <li key={transaction.id} className="rounded-2xl border-2 border-slate-300 bg-white p-5">
                  <p className={`text-lg font-semibold ${amountClass}`}>
                    {transaction.kind === "reversal"
                      ? t("payment_reversed")
                      : incoming
                        ? t("received")
                        : t("paid")} {formatMoney(transaction.amountPaise)}
                  </p>
                  <p className="mt-1 text-lg text-slate-700">
                    {formatDate(transaction.paymentDate, lang)} · {t("shipment")} {transaction.shipmentReference}
                  </p>
                  {transaction.notes ? <p className="mt-1 text-lg text-slate-700">{transaction.notes}</p> : null}
                  {transaction.isReversed && transaction.kind !== "reversal" ? (
                    <p className="mt-1 text-lg font-semibold text-red-800">{t("Reversed")}</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
