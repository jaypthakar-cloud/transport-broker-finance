import Link from "next/link";
import { cookies } from "next/headers";
import { getLanguageFromCookie } from "@/lib/finance/translations";
import { word } from "@/lib/finance/words";
import { localizedMetadata } from "@/lib/finance/metadata";
import {
  Card,
  EmptyLine,
  FilterWrap,
  PageHeader,
  SummaryCard,
  W,
} from "@/components/finance-ui";
import { btnPrimary } from "@/lib/finance/ui-classes";
import { todayIso } from "@/lib/format";
import { money } from "@/lib/finance/amount";
import { EXPENSE_CATEGORIES, listExpenses, type ExpenseCategory } from "@/lib/finance/expenses";
import { requireContext } from "@/lib/auth/context";
import { FlashNotice } from "@/app/finance/flash-notice";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Expenses", "खर्च", "ખર્ચ");
}

const CATEGORY_WORD: Record<ExpenseCategory, string> = {
  running: "cat_running",
  driver: "cat_driver",
  maintenance: "cat_maintenance",
  toll: "cat_toll",
  office: "cat_office",
  other: "cat_other",
};

function day(value: string, lang: "en" | "hi" | "gu"): string {
  const iso = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00+05:30` : value;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(lang === "hi" ? "hi-IN" : lang === "gu" ? "gu-IN" : "en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; month?: string }>;
}) {
  const ctx = await requireContext();
  const cookieStore = await cookies();
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  const params = await searchParams;
  const category = EXPENSE_CATEGORIES.includes(params.category as ExpenseCategory)
    ? (params.category as ExpenseCategory)
    : undefined;
  const items = await listExpenses(ctx, { category });

  const monthStart = `${todayIso().slice(0, 8)}01`;
  const monthItems = items.filter((e) => e.spentOn >= monthStart);
  const monthTotal = monthItems.reduce((sum, e) => sum + e.amountPaise, 0);
  const runningTotal = monthItems
    .filter((e) => e.category === "running")
    .reduce((sum, e) => sum + e.amountPaise, 0);
  const otherTotal = monthTotal - runningTotal;

  return (
    <div className="flex flex-col gap-5">
      <FlashNotice />
      <PageHeader
        titleKey="expenses_title"
        subKey="expenses_sub"
        actions={
          <Link href="/finance/expenses/new" className={btnPrimary}>
            <W k="add_expense" />
          </Link>
        }
      />

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryCard
          labelKey="expense_total"
          value={`₹${money(monthTotal)}`}
          hint={<W k="this_month" />}
          icon="receipt"
          tone="navy"
        />
        <SummaryCard
          labelKey="cat_running"
          value={`₹${money(runningTotal)}`}
          hint={<W k="this_month" />}
          icon="receipt"
          tone="navy"
        />
        <SummaryCard
          labelKey="other_expenses"
          value={`₹${money(otherTotal)}`}
          hint={<W k="this_month" />}
          icon="document"
          tone="navy"
        />
      </section>

      <Card className="overflow-hidden">
        <form className="flex flex-wrap items-center gap-2 border-b border-[#E2E8F0] px-4 py-4 sm:px-5">
          <FilterWrap>
            <select
              name="category"
              defaultValue={category ?? ""}
              aria-label={word("category", lang)}
              className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-base text-[#0F172A]"
            >
              <option value="">
                <W k="all_categories" />
              </option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  <W k={CATEGORY_WORD[c]} />
                </option>
              ))}
            </select>
          </FilterWrap>
          <button
            type="submit"
            className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-4 text-base font-semibold text-[#0F172A]"
          >
            <W k="apply" />
          </button>
          {category ? (
            <Link
              href="/finance/expenses"
              className="min-h-[44px] rounded-lg px-3 py-3 text-base font-semibold text-[#1D4ED8]"
            >
              <W k="reset" />
            </Link>
          ) : null}
        </form>

        {items.length === 0 ? (
          <div className="px-5">
            <EmptyLine k="empty_expenses" />
          </div>
        ) : (
          <>
            <table className="hidden w-full lg:table">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-left">
                  {["date", "category", "paid_to", "description", "amount", "action"].map((k) => (
                    <th key={k} className="px-4 py-3 text-base font-semibold text-[#64748B]">
                      <W k={k} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {items.map((e) => (
                  <tr key={e.id} className="border-b border-[#F1F5F9] last:border-0">
                    <td className="px-4 py-3 text-base text-[#334155]">{day(e.spentOn, lang)}</td>
                    <td className="px-4 py-3">
                      <span className="rounded-full bg-[#F1F5F9] px-3 py-1 text-base font-semibold text-[#334155]">
                        <W k={CATEGORY_WORD[e.category]} />
                      </span>
                    </td>
                    <td className="px-4 py-3 text-base text-[#0F172A]">{e.paidTo ?? "—"}</td>
                    <td className="px-4 py-3 text-base text-[#64748B]">{e.notes ?? "—"}</td>
                    <td className="tabular px-4 py-3 text-base font-semibold text-[#B91C1C]">
                      ₹{money(e.amountPaise)}
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        href={`/finance/expenses/${e.id}`}
                        className="text-base font-semibold text-[#1D4ED8]"
                      >
                        <W k="view" />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="divide-y divide-[#F1F5F9] px-4 lg:hidden">
              {items.map((e) => (
                <li key={e.id} className="py-3">
                  <Link href={`/finance/expenses/${e.id}`} className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-base font-semibold text-[#0F172A]">
                        <W k={CATEGORY_WORD[e.category]} />
                      </p>
                      <p className="text-[15px] text-[#64748B]">
                        {day(e.spentOn, lang)}
                        {e.paidTo ? ` · ${e.paidTo}` : ""}
                      </p>
                      {e.notes ? (
                        <p className="break-words text-[15px] text-[#64748B]">{e.notes}</p>
                      ) : null}
                    </div>
                    <p className="tabular shrink-0 text-base font-bold text-[#B91C1C]">
                      ₹{money(e.amountPaise)}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] px-4 py-3 text-base text-[#64748B] sm:px-5">
          <span>
            <W k="showing" /> {items.length}
          </span>
          <span>
            <W k="expense_total" />{" "}
            <span className="font-semibold text-[#0F172A]">
              ₹{money(items.reduce((sum, e) => sum + e.amountPaise, 0))}
            </span>
          </span>
        </div>
      </Card>

    </div>
  );
}

