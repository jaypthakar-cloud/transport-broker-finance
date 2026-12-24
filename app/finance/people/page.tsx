import { AddPersonForm } from "@/app/finance/people/add-person";
import Link from "next/link";
import { cookies } from "next/headers";
import { requireContext } from "@/lib/auth/context";
import { moneyPeople } from "@/lib/finance/reports";
import { createTranslator, getLanguageFromCookie } from "@/lib/finance/translations";
import { formatMoney } from "@/lib/finance/ui";
import { localizedMetadata } from "@/lib/finance/metadata";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Contacts", "संपर्क", "સંપર્કો");
}

export default async function PeoplePage() {
  const [ctx, cookieStore] = await Promise.all([requireContext(), cookies()]);
  const { t } = createTranslator(getLanguageFromCookie(cookieStore.get("app_language")?.value));
  const people = await moneyPeople(ctx);
  const customers = people.filter((person) => person.side === "receive");
  const truckOwners = people.filter((person) => person.side === "pay");

  return (
    <div className="space-y-8 text-lg">
      <header>
        <Link href="/finance" className="inline-flex min-h-14 items-center text-lg font-semibold text-blue-800 underline">
          {t("back_to_home")}
        </Link>
        <h1 className="mt-3 text-3xl font-bold text-slate-950">{t("contacts")}</h1>
      </header>
      <AddPersonForm />
      <PeopleSection title={t("customer")} people={customers} empty={t("no_customers_owed")} />
      <PeopleSection title={t("truck_owner")} people={truckOwners} empty={t("no_owners_owed")} />
    </div>
  );
}

function PeopleSection({
  title,
  people,
  empty,
}: {
  title: string;
  people: Array<{ contactId: string; name: string; amountPaise: number }>;
  empty: string;
}) {
  return (
    <section aria-label={title}>
      <h2 className="text-2xl font-bold text-slate-950">{title}</h2>
      {people.length === 0 ? (
        <p className="mt-3 rounded-2xl border-2 border-dashed border-slate-300 bg-white p-5 text-lg text-slate-700">
          {empty}
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {people.map((person) => (
            <li key={person.contactId}>
              <Link
                href={`/finance/people/${person.contactId}`}
                className="flex min-h-20 items-center justify-between gap-4 rounded-2xl border-2 border-slate-300 bg-white px-5 py-4 shadow-sm hover:border-blue-500"
              >
                <span className="min-w-0 text-[22px] font-bold text-slate-950">{person.name}</span>
                <span className="tabular shrink-0 text-[22px] font-bold text-slate-900">
                  {formatMoney(person.amountPaise)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
