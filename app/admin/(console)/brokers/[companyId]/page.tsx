import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin/auth";
import { getCompanyDetail, listNotes } from "@/lib/admin/console";
import {
  AdminStatus,
  Panel,
  daysQuiet,
  paidUntilLabel,
  shortDate,
  shortDateTime,
  telHref,
} from "@/components/owner-console";
import { saveNoteAction, savePlanAction, setBrokerPasswordAction } from "../../actions";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function CountBox({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border-2 border-stone-200 bg-white px-3 py-4">
      <p className="text-base font-semibold text-stone-700">{label}</p>
      <p className="tabular mt-1 text-3xl font-bold text-[#14532D]">{value}</p>
    </div>
  );
}

export default async function BrokerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ companyId: string }>;
  searchParams: Promise<{
    saved?: string;
    error?: string;
    passwordSaved?: string;
    passwordError?: string;
    planSaved?: string;
    planError?: string;
  }>;
}) {
  await requireAdmin();

  const { companyId } = await params;
  if (!UUID_RE.test(companyId)) notFound();

  const { saved, error, passwordSaved, passwordError, planSaved, planError } = await searchParams;
  const company = await getCompanyDetail(companyId);
  if (!company) notFound();

  const notes = await listNotes(companyId);

  return (
    <div className="flex flex-col gap-6">
      <Link href="/admin" className="text-lg font-semibold text-[#14532D] underline">
        Back to all brokers
      </Link>

      <header>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-3xl font-bold leading-tight">{company.companyName}</h1>
          <AdminStatus status={company.status} />
        </div>
        <p className="mt-2 text-lg text-stone-700">
          Owner: <span className="font-semibold text-stone-900">{company.ownerName}</span>
        </p>
      </header>

      <Panel title="Contact">
        <div className="flex flex-col gap-3 px-4 py-4 text-lg">
          <p>
            <span className="font-semibold">Phone: </span>
            {company.phone ? (
              <a className="font-semibold text-[#14532D] underline" href={telHref(company.phone)}>
                {company.phone}
              </a>
            ) : (
              "Not given"
            )}
          </p>
          <p className="break-words">
            <span className="font-semibold">Email: </span>
            {company.email ? (
              <a className="font-semibold text-[#14532D] underline" href={`mailto:${company.email}`}>
                {company.email}
              </a>
            ) : (
              "Not given"
            )}
          </p>
          <p>
            <span className="font-semibold">Signed up: </span>
            {shortDate(company.signedUpAt)}
          </p>
          <p>
            <span className="font-semibold">Last seen: </span>
            {shortDate(company.lastSeenAt)}
            {company.lastSeenAt ? ` (${daysQuiet(company.lastSeenAt)} days ago)` : ""}
          </p>
        </div>
      </Panel>

      <Panel title="Plan">
        <div className="px-4 py-4">
          <p className="text-base text-stone-600">
            This is bookkeeping only. No payment is taken here, and no one is blocked.
          </p>

          {planSaved ? (
            <p className="mt-3 rounded-xl border-2 border-green-300 bg-green-50 px-4 py-3 text-lg text-green-900">
              Plan saved.
            </p>
          ) : null}
          {planError ? (
            <p className="mt-3 rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 text-lg text-red-900">
              {planError}
            </p>
          ) : null}

          <form action={savePlanAction} className="mt-4 flex flex-col gap-3">
            <input type="hidden" name="companyId" value={company.companyId} />
            <label className="block">
              <span className="mb-1 block text-lg font-semibold">Plan</span>
              <select
                name="plan"
                defaultValue={company.plan}
                className="min-h-14 w-full rounded-xl border-2 border-stone-300 bg-white px-4 text-lg outline-none focus:border-green-800 focus:ring-4 focus:ring-green-100"
              >
                <option value="Trial">Trial</option>
                <option value="Paid">Paid</option>
                <option value="Free">Free</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-lg font-semibold">Paid until</span>
              <input
                type="date"
                name="paidUntil"
                defaultValue={company.paidUntil ?? ""}
                className="min-h-14 w-full rounded-xl border-2 border-stone-300 bg-white px-4 text-lg outline-none focus:border-green-800 focus:ring-4 focus:ring-green-100"
              />
            </label>
            <p className="text-lg text-stone-700">
              <span className="font-semibold">{shortDate(company.paidUntil)}</span>
              {" · "}
              {paidUntilLabel(company.paidUntil)}
            </p>
            <button
              type="submit"
              className="min-h-14 w-full rounded-xl bg-[#14532D] px-4 text-lg font-bold text-white active:bg-[#0B3B1F] sm:w-auto sm:px-8"
            >
              Save plan
            </button>
          </form>
        </div>
      </Panel>

      <Panel title="Set a new password">
        <div className="px-4 py-4">
          <p className="text-base text-stone-600">
            Use this when a broker cannot sign in. Type a new password, save it, then tell him on the
            phone. His old sessions end at once.
          </p>

          {passwordSaved ? (
            <p className="mt-3 rounded-xl border-2 border-green-300 bg-green-50 px-4 py-3 text-lg text-green-900">
              New password saved. Tell the broker now.
            </p>
          ) : null}
          {passwordError ? (
            <p className="mt-3 rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 text-lg text-red-900">
              {passwordError}
            </p>
          ) : null}

          <form action={setBrokerPasswordAction} className="mt-4 flex flex-col gap-3">
            <input type="hidden" name="companyId" value={company.companyId} />
            <label className="block">
              <span className="mb-1 block text-lg font-semibold">New password</span>
              <input
                type="text"
                name="password"
                required
                minLength={8}
                autoComplete="off"
                placeholder="At least 8 characters"
                className="min-h-14 w-full rounded-xl border-2 border-stone-300 bg-white px-4 text-lg outline-none placeholder:text-stone-500 focus:border-green-800 focus:ring-4 focus:ring-green-100"
              />
            </label>
            <button
              type="submit"
              className="min-h-14 w-full rounded-xl bg-[#14532D] px-4 text-lg font-bold text-white active:bg-[#0B3B1F] sm:w-auto sm:px-8"
            >
              Set a new password
            </button>
          </form>
        </div>
      </Panel>

      <section>
        <h2 className="text-2xl font-bold">Days used</h2>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <CountBox label="Days used in 7 days" value={company.daysUsedLast7} />
          <CountBox label="Days used in 30 days" value={company.daysUsedLast30} />
        </div>
      </section>

      <section>
        <h2 className="text-2xl font-bold">Counts</h2>
        <p className="mt-1 text-base text-stone-600">Totals only. No customer names or amounts.</p>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <CountBox label="Shipments" value={company.shipments} />
          <CountBox label="Payments" value={company.payments} />
          <CountBox label="Expenses" value={company.expenses} />
          <CountBox label="Trucks" value={company.trucks} />
          <CountBox label="Dealers" value={company.dealers} />
        </div>
      </section>

      <Panel title="Notes">
        <div className="px-4 py-4">
          <p className="text-base text-stone-600">
            Only you see these notes. Brokers never see them.
          </p>

          {saved ? (
            <p className="mt-3 rounded-xl border-2 border-green-300 bg-green-50 px-4 py-3 text-lg text-green-900">
              Note saved.
            </p>
          ) : null}
          {error ? (
            <p className="mt-3 rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 text-lg text-red-900">
              {error}
            </p>
          ) : null}

          <form action={saveNoteAction} className="mt-4 flex flex-col gap-3">
            <input type="hidden" name="companyId" value={company.companyId} />
            <label className="block">
              <span className="mb-1 block text-lg font-semibold">New note</span>
              <textarea
                name="note"
                required
                maxLength={500}
                rows={3}
                placeholder="For example: called 13 Dec, said price is high"
                className="w-full rounded-xl border-2 border-stone-300 bg-white px-4 py-3 text-lg outline-none placeholder:text-stone-500 focus:border-green-800 focus:ring-4 focus:ring-green-100"
              />
            </label>
            <button
              type="submit"
              className="min-h-14 w-full rounded-xl bg-[#14532D] px-4 text-lg font-bold text-white active:bg-[#0B3B1F] sm:w-auto sm:px-8"
            >
              Save note
            </button>
          </form>

          <h3 className="mt-8 text-xl font-bold">Saved notes</h3>
          {notes.length === 0 ? (
            <p className="mt-2 text-lg text-stone-700">No notes yet.</p>
          ) : (
            <ul className="mt-3 divide-y-2 divide-stone-100">
              {notes.map((note) => (
                <li key={note.id} className="py-3">
                  <p className="whitespace-pre-wrap break-words text-lg text-stone-900">{note.note}</p>
                  <p className="mt-1 text-base text-stone-600">{shortDateTime(note.createdAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Panel>
    </div>
  );
}
