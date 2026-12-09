import { FinanceComingSoon } from "@/components/finance-coming-soon";

export const metadata = { title: "New shipment · Truck Broker Money" };

export default function NewShipmentPage() {
  return (
    <FinanceComingSoon
      title="New shipment"
      description="Choose the dealer, the truck owner and the truck, then enter the two freight amounts."
    />
  );
}
