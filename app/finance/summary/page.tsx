import { FinanceComingSoon } from "@/components/finance-coming-soon";

export const metadata = { title: "Summary · Truck Broker Money" };

export default function SummaryPage() {
  return (
    <FinanceComingSoon
      title="Money summary"
      description="Money to receive, money to pay, and the payments received and paid. Each shown on its own."
    />
  );
}
