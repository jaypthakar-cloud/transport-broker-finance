import { PageHeader } from "@/components/finance-ui";
import { Card } from "@/components/finance-ui";
import { FlashNotice } from "@/app/finance/flash-notice";
import { ExpenseForm } from "../expense-form";
import { localizedMetadata } from "@/lib/finance/metadata";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Add expense", "खर्च जोड़ें", "ખર્ચ ઉમેરો");
}

export default function NewExpensePage() {
  return (
    <div className="flex flex-col gap-5">
      <FlashNotice />
      <PageHeader titleKey="add_expense_title" subKey="expense_form_sub" />
      <Card className="p-4 sm:p-5">
        <ExpenseForm />
      </Card>
    </div>
  );
}
