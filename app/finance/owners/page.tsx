import { FinanceComingSoon } from "@/components/finance-coming-soon";

export const metadata = { title: "Truck owners · Truck Broker Money" };

export default function OwnersPage() {
  return (
    <FinanceComingSoon
      title="Truck owners"
      description="Add a truck owner with a name and phone number, then see their trucks and money."
    />
  );
}
