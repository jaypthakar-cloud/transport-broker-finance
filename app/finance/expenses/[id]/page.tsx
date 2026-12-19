import { notFound } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { getExpense } from "@/lib/finance/expenses";
import { PageHeader } from "@/components/finance-ui";
import { Card } from "@/components/finance-ui";
import { FlashNotice } from "@/app/finance/flash-notice";
import { ExpenseForm } from "../expense-form";
import { localizedMetadata } from "@/lib/finance/metadata";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Edit expense", "खर्च बदलें", "ખર્ચ બદલો");
}

export default async function EditExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireContext();
  const { id } = await params;
  const expense = await getExpense(ctx, id);
  if (!expense) notFound();

  return (
    <div className="flex flex-col gap-5">
      <PageHeader titleKey="edit_expense_title" subKey="expense_form_sub" />
      <Card className="p-4 sm:p-5">
        <ExpenseForm expense={expense} />
      </Card>
      <FlashNotice />
    </div>
  );
}
