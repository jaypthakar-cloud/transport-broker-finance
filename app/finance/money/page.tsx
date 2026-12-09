import { FinanceComingSoon } from "@/components/finance-coming-soon";

export const metadata = { title: "Money · Truck Broker Money" };

export default function MoneyPage() {
  return (
    <FinanceComingSoon
      title="Money"
      description="Record an advance paid, money received from a dealer, or money paid to a truck owner."
    />
  );
}
