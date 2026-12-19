export type FinanceIconName =
  | "home"
  | "shipments"
  | "money"
  | "trucks"
  | "owners"
  | "customer"
  | "receive"
  | "pay"
  | "access"
  | "profile"
  | "translate"
  | "chevron"
  | "check"
  | "logout";

export const FINANCE_ROUTE_ICONS: Record<string, FinanceIconName> = {
  "/finance": "home",
  "/finance/shipments": "shipments",
  "/finance/money": "money",
  "/finance/trucks": "trucks",
  "/finance/owners": "owners",
  "/finance/access": "access",
  "/finance/profile": "profile",
};

export function FinanceIcon({
  name,
  size = 24,
  className = "",
}: {
  name: FinanceIconName;
  size?: number;
  className?: string;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className,
    "aria-hidden": true as const,
    focusable: false as const,
  };

  switch (name) {
    case "shipments":
      return <svg {...common}><path d="m12 3 9 5-9 5-9-5 9-5Z" /><path d="m3 8 9 5 9-5M3 8v9l9 5 9-5V8M12 13v9" /></svg>;
    case "money":
      return <svg {...common}><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="12" cy="12" r="3" /><path d="M6 9h.01M18 15h.01" /></svg>;
    case "trucks":
      return <svg {...common}><path d="M3 16V7h11v9H3Z" /><path d="M14 10h4l3 3v3h-7v-6Z" /><circle cx="7" cy="18" r="2" /><circle cx="18" cy="18" r="2" /></svg>;
    case "owners":
    case "profile":
      return <svg {...common}><circle cx="12" cy="8" r="3.5" /><path d="M4 20c0-3.5 3.5-5.5 8-5.5s8 2 8 5.5" /></svg>;
    case "customer":
      return <svg {...common}><circle cx="9" cy="8" r="3" /><path d="M3 20c0-3 2.6-5 6-5s6 2 6 5" /><path d="M16 5.5a3 3 0 0 1 0 5.5m2 3c2 .8 3 2.2 3 4" /></svg>;
    case "receive":
      return <svg {...common}><rect x="3" y="5" width="15" height="14" rx="2" /><path d="M7 10h7M7 14h4M19 9v9m-3-3 3 3 3-3" /></svg>;
    case "pay":
      return <svg {...common}><rect x="3" y="5" width="15" height="14" rx="2" /><path d="M7 10h7M7 14h4M19 15V6m-3 3 3-3 3 3" /></svg>;
    case "access":
      return <svg {...common}><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3" /></svg>;
    case "translate":
      return <svg {...common}><path d="m5 8 4 4 4-4M9 4v8" /><path d="M3 6h12M6 16h12m-6-3 4 7m2-7-4 7" /></svg>;
    case "chevron":
      return <svg {...common}><path d="m7 10 5 5 5-5" /></svg>;
    case "check":
      return <svg {...common}><path d="m5 12 4 4L19 6" /></svg>;
    case "logout":
      return <svg {...common}><path d="M10 17l5-5-5-5M15 12H3" /><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6" /></svg>;
    default:
      return <svg {...common}><path d="m3 11 9-8 9 8" /><path d="M5 10v10h14V10M9 20v-6h6v6" /></svg>;
  }
}
