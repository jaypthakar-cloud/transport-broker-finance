import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import {
  getActivityCounts,
  getSignupRows,
  getUsageCalendar,
  listAppErrors,
  listCompanies,
  listFailedSignIns,
  type ConsoleCompany,
} from "@/lib/admin/console";
import {
  AdminStatus,
  BigNumber,
  Panel,
  UsageColumns,
  daysQuiet,
  shortDate,
  shortDateTime,
  telHref,
} from "@/components/owner-console";

export const dynamic = "force-dynamic";
export const metadata = { title: "Owner console" };

function NeverSignedIn() {
  return (
    <span className="inline-block rounded-full border-2 border-stone-400 bg-stone-200 px-2 py-0.5 text-base font-semibold text-stone-800">
      Never signed in
    </span>
  );
}

function SignupList({ rows }: { rows: ConsoleCompany[] }) {
  if (rows.length === 0) {
    return <p className="mt-2 text-lg text-stone-600">No new companies in this period.</p>;
  }

  return (
    <ul className="mt-2 divide-y-2 divide-stone-100">
      {rows.map((company) => (
        <li key={company.companyId} className="py-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <Link
              href={`/admin/brokers/${company.companyId}`}
              className="text-xl font-bold text-[#14532D] underline"
            >
              {company.companyName}
            </Link>
            {company.lastSeenAt === null ? <NeverSignedIn /> : null}
          </div>
          <p className="mt-1 text-lg text-stone-700">{company.ownerName}</p>
          <p className="mt-1 break-words text-base text-stone-600">
            {company.phone ?? "No phone"} · {company.email ?? "No email"}
          </p>
          <p className="mt-1 text-base text-stone-600">
            Signed up {shortDate(company.signedUpAt)}
          </p>
        </li>
      ))}
    </ul>
  );
}

export default async function OwnerConsoleHome({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  await requireAdmin();

  const { q } = await searchParams;
  const needle = (q ?? "").trim().toLowerCase();
  const [counts, companies, signups7, signups30, usage, failures, errors] = await Promise.all([
    getActivityCounts(),
    listCompanies(),
    getSignupRows(7),
    getSignupRows(30),
    getUsageCalendar(30),
    listFailedSignIns(20),
    listAppErrors(20),
  ]);

  const rows = needle
    ? companies.filter((company) =>
        [company.companyName, company.ownerName, company.phone ?? "", company.email ?? ""]
          .join(" ")
          .toLowerCase()
          .includes(needle),
      )
    : companies;

  const quiet = companies
    .filter((company) => company.lastSeenAt !== null && daysQuiet(company.lastSeenAt) >= 7)
    .slice(0, 20);

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h1 className="text-3xl font-bold leading-tight">How the brokers are doing</h1>
        <p className="mt-2 text-lg text-stone-700">
          Counts only. Broker customer names, shipment numbers and amounts are not shown here.
        </p>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <BigNumber label="Opened today" value={counts.today} hint="Brokers who opened the app today" />
        <BigNumber label="Opened in 7 days" value={counts.last7} hint="Brokers who opened the app in the last 7 days" />
        <BigNumber label="Opened in 30 days" value={counts.last30} hint="Brokers who opened the app in the last 30 days" />
      </section>

      <Panel title="New sign-ups">
        <div className="px-4 py-4">
          <div>
            <h3 className="text-xl font-bold">
              Last 7 days ({signups7.length})
            </h3>
            <SignupList rows={signups7} />
          </div>

          <div className="mt-6 border-t-2 border-stone-100 pt-4">
            <h3 className="text-xl font-bold">
              Last 30 days ({signups30.length})
            </h3>
            <SignupList rows={signups30} />
          </div>
        </div>
      </Panel>

      <Panel title="Days opened, last 30 days">
        <div className="px-4 py-4">
          <p className="text-base text-stone-600">
            One column for each day. A dark column means the company opened the app that day.
          </p>

          {usage.rows.length === 0 ? (
            <p className="mt-4 text-lg text-stone-700">No companies yet.</p>
          ) : (
            <>
              <ul className="mt-4 divide-y-2 divide-stone-100">
                {usage.rows.map((row) => (
                  <li key={row.companyId} className="py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <Link
                        href={`/admin/brokers/${row.companyId}`}
                        className="text-lg font-semibold text-stone-900 underline"
                      >
                        {row.companyName}
                      </Link>
                      <span className="text-base text-stone-600">
                        {row.openedCount} of {usage.days.length} days
                      </span>
                    </div>
                    <div className="mt-2">
                      <UsageColumns days={usage.days} opened={row.opened} />
                    </div>
                  </li>
                ))}
              </ul>
              <div className="mt-2 flex justify-between text-base text-stone-600">
                <span>{shortDate(usage.days[0] ?? null)}</span>
                <span>{shortDate(usage.days[usage.days.length - 1] ?? null)}</span>
              </div>
            </>
          )}
        </div>
      </Panel>

      <Panel title="Failed sign-ins">
        <div className="px-4 py-4">
          <p className="text-base text-stone-600">
            The last {failures.length} failed tries. The last 100 are kept.
          </p>

          {failures.length === 0 ? (
            <p className="mt-3 text-lg text-stone-700">No failed sign-ins yet.</p>
          ) : (
            <ul className="mt-3 divide-y-2 divide-stone-100">
              {failures.map((attempt) => (
                <li key={attempt.id} className="py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <span className="break-all text-lg font-semibold text-stone-900">
                      {attempt.email}
                    </span>
                    <span className="text-base text-stone-600">
                      {shortDateTime(attempt.attemptedAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-base text-stone-700">{attempt.reason}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Panel>

      <Panel title="App errors">
        <div className="px-4 py-4">
          <p className="text-base text-stone-600">
            The last {errors.length} errors. No names, phone numbers or emails are kept.
          </p>

          {errors.length === 0 ? (
            <p className="mt-3 text-lg text-stone-700">No app errors yet.</p>
          ) : (
            <ul className="mt-3 divide-y-2 divide-stone-100">
              {errors.map((item) => (
                <li key={item.id} className="py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <span className="break-all text-lg font-semibold text-stone-900">
                      {item.page}
                    </span>
                    <span className="text-base text-stone-600">
                      {shortDateTime(item.occurredAt)}
                    </span>
                  </div>
                  <p className="mt-1 break-words text-base text-stone-700">{item.message}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Panel>

      <section>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="text-2xl font-bold">All brokers</h2>
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-base text-stone-600">
              {rows.length} {rows.length === 1 ? "broker" : "brokers"} shown
            </p>
            <a
              href="/admin/export"
              className="flex min-h-12 items-center rounded-xl border-2 border-stone-300 bg-white px-4 text-lg font-semibold text-stone-800 active:bg-stone-50"
            >
              Download CSV
            </a>
          </div>
        </div>

        <form action="/admin" method="get" className="mt-4 flex flex-col gap-3 sm:flex-row">
          <input
            type="search"
            name="q"
            defaultValue={q ?? ""}
            placeholder="Search name, owner, phone or email"
            aria-label="Search brokers"
            className="min-h-14 w-full rounded-xl border-2 border-stone-300 bg-white px-4 text-lg text-stone-900 outline-none placeholder:text-stone-500 focus:border-green-800 focus:ring-4 focus:ring-green-100"
          />
          <div className="flex gap-3">
            <button
              type="submit"
              className="min-h-14 flex-1 rounded-xl bg-[#14532D] px-6 text-lg font-bold text-white active:bg-[#0B3B1F]"
            >
              Search
            </button>
            {needle ? (
              <Link
                href="/admin"
                className="flex min-h-14 items-center justify-center rounded-xl border-2 border-stone-300 bg-white px-5 text-lg font-semibold text-stone-800"
              >
                Clear
              </Link>
            ) : null}
          </div>
        </form>

        <div className="mt-4 overflow-hidden rounded-2xl border-2 border-stone-200 bg-white">
          {rows.length === 0 ? (
            <p className="px-4 py-8 text-lg text-stone-700">
              No broker matches that search. Try another word.
            </p>
          ) : (
            <ul className="divide-y-2 divide-stone-100">
              {rows.map((company) => (
                <li key={company.companyId}>
                  <Link
                    href={`/admin/brokers/${company.companyId}`}
                    className="block px-4 py-4 active:bg-stone-50"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <span className="text-xl font-bold">{company.companyName}</span>
                      <AdminStatus status={company.status} />
                    </div>
                    <p className="mt-1 text-lg text-stone-700">{company.ownerName}</p>
                    <p className="mt-1 break-words text-base text-stone-600">
                      {company.phone ?? "No phone"} · {company.email ?? "No email"}
                    </p>
                    <p className="mt-1 text-base text-stone-600">
                      Signed up {shortDate(company.signedUpAt)} · Last seen {shortDate(company.lastSeenAt)}
                    </p>
                    <p className="mt-1 text-base text-stone-600">
                      Plan {company.plan}
                      {company.paidUntil ? ` · Paid until ${shortDate(company.paidUntil)}` : ""}
                    </p>
                    {company.noteCount > 0 ? (
                      <p className="mt-1 text-base font-semibold text-[#14532D]">
                        {company.noteCount} {company.noteCount === 1 ? "note" : "notes"}
                      </p>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="rounded-2xl border-2 border-amber-500 bg-amber-50 px-4 py-4">
        <h2 className="text-2xl font-bold text-amber-950">Quiet brokers</h2>
        <p className="mt-1 text-lg text-amber-900">Not seen on the app for 7 days or more.</p>

        {quiet.length === 0 ? (
          <p className="mt-4 text-lg text-amber-900">Every broker has used the app in the last 7 days.</p>
        ) : (
          <ul className="mt-4 divide-y-2 divide-amber-200">
            {quiet.map((company) => (
              <li key={company.companyId} className="py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                  <Link href={`/admin/brokers/${company.companyId}`} className="text-lg font-bold text-amber-950 underline">
                    {company.companyName}
                  </Link>
                  <span className="text-base font-semibold text-amber-900">
                    {company.lastSeenAt ? `${daysQuiet(company.lastSeenAt)} days quiet` : "Never used"}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1 text-lg">
                  {company.phone ? (
                    <a className="font-semibold text-[#14532D] underline" href={telHref(company.phone)}>
                      Call {company.phone}
                    </a>
                  ) : null}
                  {company.email ? (
                    <a className="font-semibold text-[#14532D] underline" href={`mailto:${company.email}`}>
                      Email {company.email}
                    </a>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
