import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { listShipmentsPage } from "@/lib/finance/shipments";
import { Icon } from "@/components/icon";
import { PageHeader, W } from "@/components/finance-ui";
import { ShipmentsBrowser, type ShipmentTab } from "@/components/shipments-browser";
import { btnPrimary } from "@/lib/finance/ui-classes";
import { money } from "@/lib/finance/amount";
import { localizedMetadata } from "@/lib/finance/metadata";
import { FlashNotice } from "@/app/finance/flash-notice";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Shipments", "भाड़े", "ભાડાં");
}

const STATUS_TABS = [
  { key: "", label: "all_word" },
  { key: "draft", label: "st_draft" },
  { key: "in_transit", label: "st_in_transit" },
  { key: "delivered", label: "st_delivered" },
] as const;

export default async function ShipmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; period?: string; ok?: string; error?: string }>;
}) {
  const ctx = await requireContext();
  const params = await searchParams;
  const body = await listShipmentsPage(ctx, {
    status: (params.status || undefined) as never,
    period: stamp(params.period),
    limit: 100,
  });

  const items = body.items;
  const activeCount = items.filter((s) => s.status !== "completed" && s.status !== "cancelled").length;
  const toReceive = items.reduce((sum, s) => sum + Math.max(0, s.balance.dealerOutstandingPaise), 0);
  const toPay = items.reduce((sum, s) => sum + Math.max(0, s.balance.truckOwnerOutstandingPaise), 0);

  const counts: Record<string, number> = { "": items.length };
  for (const s of items) counts[s.status] = (counts[s.status] ?? 0) + 1;

  const href = (status: string) => {
    const p = new URLSearchParams();
    if (stamp(params.period)) p.set("period", stamp(params.period)!);
    if (status) p.set("status", status);
    const qs = p.toString();
    return `/finance/shipments${qs ? `?${qs}` : ""}`;
  };

  const tabs: ShipmentTab[] = STATUS_TABS.map((tab) => ({
    key: tab.key,
    label: tab.label,
    count: counts[tab.key] ?? 0,
    href: href(tab.key),
  }));

  return (
    <div className="flex flex-col gap-5">
      <FlashNotice ok={params.ok} error={params.error} />
      <PageHeader
        titleKey="nav_shipments"
        subKey="shipments_sub"
        actions={
          <Link href="/finance/shipments/new" className={btnPrimary}>
            <Icon name="plus" size={18} />
            <W k="new_shipment" />
          </Link>
        }
      />

      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <p className="text-base text-[#64748B]">
          {activeCount}{" "}
          <W k={activeCount === 1 ? "active_shipment_one" : "active_shipments"} />
        </p>
        <p className="text-base font-semibold text-[#047857]">
          <W k="to_receive" /> ₹{money(toReceive)}
        </p>
        <p className="text-base font-semibold text-[#B91C1C]">
          <W k="to_pay" /> ₹{money(toPay)}
        </p>
      </div>

      <ShipmentsBrowser
        items={items}
        initialQuery={params.q ?? ""}
        status={params.status ?? ""}
        period={params.period ?? ""}
        tabs={tabs}
        total={body.total}
      />
    </div>
  );
}

/** Keep only the two values the page understands. */
function stamp(value: string | undefined): string | undefined {
  return value === "month" ? "month" : undefined;
}
