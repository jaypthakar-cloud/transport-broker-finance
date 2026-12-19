import Link from "next/link";
import { W } from "@/components/finance-ui";
import { L } from "@/components/t";
import { EXPENSE_CATEGORIES, type Expense, type ExpenseCategory } from "@/lib/finance/expenses";
import { saveExpenseAction, deleteExpenseAction } from "@/app/finance/data-actions";
import { CheckForm, FieldError } from "@/components/form-check";
import { todayIso } from "@/lib/format";

const CATEGORY_WORD: Record<ExpenseCategory, string> = {
  running: "cat_running",
  driver: "cat_driver",
  maintenance: "cat_maintenance",
  toll: "cat_toll",
  office: "cat_office",
  other: "cat_other",
};

const field =
  "min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-base text-[#0F172A]";
const label = "mb-1 block text-base font-semibold text-[#334155]";

/** One form for a new expense and for editing an existing one. */
export function ExpenseForm({ expense }: { expense?: Expense }) {
  const today = todayIso();
  const editing = Boolean(expense);

  return (
    <div className="flex flex-col gap-4">
      <CheckForm
        action={saveExpenseAction}
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        rules={{
          amount: { amount: true },
          spentOn: { date: true },
          paidTo: { maxLen: 120 },
          notes: { maxLen: 500 },
        }}
      >
        {expense ? <input type="hidden" name="id" value={expense.id} /> : null}

        <div>
          <label className={label} htmlFor="amount">
            <W k="amount" /> (₹)
          </label>
          <input
            id="amount"
            name="amount"
            inputMode="decimal"
            defaultValue={expense ? String(expense.amountPaise / 100) : ""}
            placeholder="5000"
            className={field}
          />
          <FieldError name="amount" />
        </div>

        <div>
          <label className={label} htmlFor="category">
            <W k="category" />
          </label>
          <select
            id="category"
            name="category"
            defaultValue={expense?.category ?? "running"}
            className={field}
          >
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                <W k={CATEGORY_WORD[c]} />
              </option>
            ))}
          </select>
          <FieldError name="category" />
        </div>

        <div>
          <label className={label} htmlFor="spentOn">
            <W k="date" />
          </label>
          <input
            id="spentOn"
            type="date"
            name="spentOn"
            defaultValue={expense?.spentOn ?? today}
            className={field}
          />
          <FieldError name="spentOn" />
        </div>

        <div>
          <label className={label} htmlFor="paidTo">
            <W k="paid_to" />
          </label>
          <input
            id="paidTo"
            name="paidTo"
            maxLength={120}
            defaultValue={expense?.paidTo ?? ""}
            className={field}
          />
          <FieldError name="paidTo" />
        </div>

        <div className="sm:col-span-2">
          <label className={label} htmlFor="notes">
            <W k="description" />
          </label>
          <textarea
            id="notes"
            name="notes"
            maxLength={500}
            defaultValue={expense?.notes ?? ""}
            className={`${field} min-h-[88px] py-2`}
          />
          <FieldError name="notes" />
        </div>

        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <button
            type="submit"
            className="min-h-[44px] rounded-lg bg-[#1D4ED8] px-5 text-base font-semibold text-white"
          >
            <L en="Save expense" hi="खर्च सहेजें" gu="ખર્ચ સાચવો" />
          </button>
          <Link
            href="/finance/expenses"
            className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-5 py-3 text-base font-semibold text-[#0F172A]"
          >
            <W k="cancel" />
          </Link>
        </div>
      </CheckForm>

      {editing ? (
        <form action={deleteExpenseAction} className="border-t border-[#E2E8F0] pt-4">
          <input type="hidden" name="id" value={expense!.id} />
          <p className="mb-2 text-[15px] text-[#64748B]">
            <L
              en="Deleting removes this expense for good."
              hi="हटाने पर यह खर्च हमेशा के लिए चला जाएगा।"
              gu="કાઢી નાખવાથી આ ખર્ચ કાયમ માટે જતો રહેશે."
            />
          </p>
          <button
            type="submit"
            className="min-h-[44px] rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] px-5 text-base font-semibold text-[#B91C1C]"
          >
            <W k="delete_expense" />
          </button>
        </form>
      ) : null}
    </div>
  );
}
