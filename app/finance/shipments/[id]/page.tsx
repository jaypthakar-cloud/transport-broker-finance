import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { getShipment } from "@/lib/finance/shipments";
import { searchContacts } from "@/lib/finance/contacts";
import { searchTrucks } from "@/lib/finance/trucks";
import { getLanguageFromCookie } from "@/lib/finance/translations";
import { PageHeader, W } from "@/components/finance-ui";
import { WhatsAppButton } from "@/components/whatsapp-button";
import { money, signedMoney, tripProfitPaise } from "@/lib/finance/amount";
import { FlashNotice } from "../../flash-notice";
import { updateShipmentAction } from "../../data-actions";
import { localizedMetadata } from "@/lib/finance/metadata";
import { ShipmentForm, onePerPerson } from "../shipment-form";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Edit trip", "भाड़ा बदलें", "ભાડું બદલો");
}

export default async function EditShipmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const [{ id }, ctx, cookieStore, query] = await Promise.all([
    params,
    requireContext(),
    cookies(),
    searchParams,
  ]);
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);

  let shipment;
  try {
    shipment = await getShipment(ctx, id);
  } catch {
    notFound();
  }

  const [dealerRows, ownerRows, trucks] = await Promise.all([
    searchContacts(ctx, { role: "dealer", limit: 100 }),
    searchContacts(ctx, { role: "truck_owner", limit: 100 }),
    searchTrucks(ctx, { limit: 200 }),
  ]);

  const dealers = onePerPerson(dealerRows);
  const owners = onePerPerson(ownerRows);

  // The saved dealer, owner or truck must stay selectable even if it is not in
  // the first 100 rows of its list.
  if (!dealers.some((dealer) => dealer.id === shipment.dealerContactId)) {
    dealers.unshift({
      ...({} as (typeof dealers)[number]),
      id: shipment.dealerContactId,
      name: shipment.dealerName,
      phone: shipment.dealerPhone,
    });
  }
  if (!owners.some((owner) => owner.id === shipment.truckOwnerContactId)) {
    owners.unshift({
      ...({} as (typeof owners)[number]),
      id: shipment.truckOwnerContactId,
      name: shipment.truckOwnerName,
      phone: shipment.truckOwnerPhone,
    });
  }
  if (!trucks.some((truck) => truck.id === shipment.truckId)) {
    trucks.unshift({
      ...({} as (typeof trucks)[number]),
      id: shipment.truckId,
      registrationNumber: shipment.truckRegistration,
      ownerName: shipment.truckOwnerName,
    });
  }

  const profit = tripProfitPaise(shipment);

  return (
    <div className="flex flex-col gap-4">
      <PageHeader titleKey="edit_trip_title" subKey="edit_trip_sub" />
      <div className="w-full lg:w-auto">
        <WhatsAppButton
          kind="trip"
          companyName={ctx.orgName}
          reference={shipment.referenceNumber}
          toGetPaise={shipment.balance.dealerOutstandingPaise}
          toPayPaise={shipment.balance.truckOwnerOutstandingPaise}
        />
      </div>
      {profit != null || shipment.dieselPaise != null ? (
        <div className="rounded-2xl border-2 border-slate-200 bg-white p-4">
          {profit != null ? (
            <p className={`text-xl font-bold ${profit < 0 ? "text-[#B91C1C]" : "text-[#047857]"}`}>
              <W k="trip_profit" /> {signedMoney(profit)}
            </p>
          ) : null}
          {shipment.dieselPaise != null ? (
            <p className="mt-1 text-base text-[#334155]">
              <W k="diesel_word" /> ₹{money(shipment.dieselPaise)}
            </p>
          ) : null}
        </div>
      ) : null}
      <FlashNotice ok={query?.ok} error={query?.error} />
      <ShipmentForm
        action={updateShipmentAction}
        dealers={dealers}
        owners={owners}
        trucks={trucks}
        lang={lang}
        shipment={shipment}
        submitLabelKey="save_trip"
        cancelHref="/finance/shipments"
      />
    </div>
  );
}
