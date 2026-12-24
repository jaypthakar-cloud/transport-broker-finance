import { AddPersonForm } from "@/app/finance/people/add-person";
import Link from "next/link";
import { cookies } from "next/headers";
import { requireContext } from "@/lib/auth/context";
import { searchContacts } from "@/lib/finance/contacts";
import { searchTrucks } from "@/lib/finance/trucks";
import { createTranslator, getLanguageFromCookie } from "@/lib/finance/translations";
import { L } from "@/components/t";
import { btnSecondary } from "@/lib/finance/ui-classes";
import { FlashNotice } from "../../flash-notice";
import { createShipmentAction } from "../../data-actions";
import { localizedMetadata } from "@/lib/finance/metadata";
import { ShipmentForm, onePerPerson } from "../shipment-form";
export function generateMetadata() {
  return localizedMetadata("New shipment", "नया भाड़ा", "નવું ભાડું");
}
export const dynamic = "force-dynamic";

export default async function NewShipmentPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const cookieStore = await cookies();
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  const { t } = createTranslator(lang);
  const ctx = await requireContext();
  const params = await searchParams;

  const [dealerRows, ownerRows, trucks] = await Promise.all([
    searchContacts(ctx, { role: "dealer", limit: 100 }),
    searchContacts(ctx, { role: "truck_owner", limit: 100 }),
    searchTrucks(ctx, { limit: 200 }),
  ]);
  const dealers = onePerPerson(dealerRows);
  const owners = onePerPerson(ownerRows);

  const notReady = dealers.length === 0 || owners.length === 0 || trucks.length === 0;

  return (
    <>
      <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">{t("new_shipment")}</h1>
      <p className="mt-1 text-slate-600">{t("new shipment desc")}</p>

      <FlashNotice error={params?.error} />

      {notReady ? (
        <div className="mt-6 space-y-3">
          <p className="font-semibold">
            <L en="Add what’s missing to start your shipment." hi="भाड़ा शुरू करने के लिए बाकी जानकारी जोड़ें।" gu="ભાડું શરૂ કરવા માટે બાકી માહિતી ઉમેરો." />
          </p>
          {(!dealers.length || !owners.length) && (
            <AddPersonForm only={dealers.length ? "truck_owner" : owners.length ? "dealer" : undefined} />
          )}
          {!trucks.length && (
            <Link className={btnSecondary} href="/finance/trucks">{t("add_new_truck")}</Link>
          )}
        </div>
      ) : (
        <>
          <div className="mt-4"><AddPersonForm /></div>
          <ShipmentForm
            action={createShipmentAction}
            dealers={dealers}
            owners={owners}
            trucks={trucks}
            lang={lang}
            submitLabelKey="create_shipment"
            cancelHref="/finance/shipments"
          />
        </>
      )}
    </>
  );
}
