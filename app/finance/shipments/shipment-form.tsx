import Link from "next/link";
import { createTranslator, type Language } from "@/lib/finance/translations";
import { word } from "@/lib/finance/words";
import { formInputClass } from "@/components/ui";
import { CheckForm, FieldError } from "@/components/form-check";
import type { ContactWithCounts } from "@/lib/finance/contacts";
import type { ShipmentDetail, Truck } from "@/lib/finance/types";

const label = "mb-1 block text-base font-semibold text-slate-700";

/** One simple trip form for New shipment and Edit trip. */
export function ShipmentForm({
  action,
  dealers,
  owners,
  trucks,
  lang,
  shipment,
  submitLabelKey,
  cancelHref,
}: {
  action: (formData: FormData) => void | Promise<void>;
  dealers: ContactWithCounts[];
  owners: ContactWithCounts[];
  trucks: Truck[];
  lang: Language;
  shipment?: ShipmentDetail;
  submitLabelKey: string;
  cancelHref: string;
}) {
  const { t } = createTranslator(lang);
  const rupees = (paise: number | null | undefined) =>
    paise == null ? "" : String(paise / 100);

  return (
    <CheckForm
      action={action}
      className="mt-6 space-y-4 rounded-2xl border-2 border-slate-200 bg-white p-5"
      rules={{
        dealerContactId: { required: true, select: true },
        truckOwnerContactId: { required: true, select: true },
        truckId: { required: true, select: true },
        dealerFreight: { amount: true },
        truckOwnerFreight: { amount: true },
        referenceNumber: { maxLen: 40 },
        goodsDescription: { maxLen: 200 },
        loadingLocation: { maxLen: 120 },
        deliveryLocation: { maxLen: 120 },
      }}
    >
      {shipment ? <input type="hidden" name="shipmentId" value={shipment.id} /> : null}

      <label className="block">
        <span className={label}>{t("dealer")}</span>
        <select
          name="dealerContactId"
          defaultValue={shipment?.dealerContactId ?? ""}
          className={formInputClass}
        >
          <option value="" disabled>
            {t("dealer")}
          </option>
          {dealers.map((dealer) => (
            <option key={dealer.id} value={dealer.id}>
              {dealer.name} · {dealer.phone}
            </option>
          ))}
        </select>
        <FieldError name="dealerContactId" />
      </label>

      <label className="block">
        <span className={label}>{t("truck_owner")}</span>
        <select
          name="truckOwnerContactId"
          defaultValue={shipment?.truckOwnerContactId ?? ""}
          className={formInputClass}
        >
          <option value="" disabled>
            {t("truck_owner")}
          </option>
          {owners.map((owner) => (
            <option key={owner.id} value={owner.id}>
              {owner.name} · {owner.phone}
            </option>
          ))}
        </select>
        <FieldError name="truckOwnerContactId" />
      </label>

      <label className="block">
        <span className={label}>{t("truck")}</span>
        <select name="truckId" defaultValue={shipment?.truckId ?? ""} className={formInputClass}>
          <option value="" disabled>
            {t("truck")}
          </option>
          {trucks.map((truck) => (
            <option key={truck.id} value={truck.id}>
              {truck.registrationNumber} · {truck.ownerName ?? ""}
            </option>
          ))}
        </select>
        <FieldError name="truckId" />
      </label>

      <label className="block">
        <span className={label}>{t("Dealer freight (₹)")}</span>
        <input
          name="dealerFreight"
          type="number"
          min="0"
          step="1"
          defaultValue={rupees(shipment?.dealerFreightPaise)}
          className={formInputClass}
        />
        <FieldError name="dealerFreight" />
      </label>

      <label className="block">
        <span className={label}>{t("Truck owner freight (₹)")}</span>
        <input
          name="truckOwnerFreight"
          type="number"
          min="0"
          step="1"
          defaultValue={rupees(shipment?.truckOwnerFreightPaise)}
          className={formInputClass}
        />
        <FieldError name="truckOwnerFreight" />
      </label>

      <label className="block">
        <span className={label}>{t("Diesel for this trip")}</span>
        <input
          name="diesel"
          type="number"
          min="0"
          step="1"
          inputMode="numeric"
          defaultValue={rupees(shipment?.dieselPaise)}
          className={formInputClass}
        />
        <FieldError name="diesel" />
      </label>

      <label className="block">
        <span className={label}>{t("Return load")}</span>
        <select name="returnLoad" defaultValue={shipment?.returnLoad ?? ""} className={formInputClass}>
          <option value="">{t("Choose (optional)")}</option>
          <option value="empty">{t("Coming back empty")}</option>
          <option value="booked">{t("Return load booked")}</option>
        </select>
        <FieldError name="returnLoad" />
      </label>

      {shipment ? (
        <label className="block">
          <span className={label}>{t("status")}</span>
          <select name="status" defaultValue={shipment.status} className={formInputClass}>
            {(["draft", "in_transit", "delivered", "completed", "cancelled"] as const).map(
              (status) => (
                <option key={status} value={status}>
                  {word(`st_${status}`, lang)}
                </option>
              ),
            )}
          </select>
          <FieldError name="status" />
        </label>
      ) : null}

      <label className="block">
        <span className={label}>{t("reference_number")}</span>
        <input
          name="referenceNumber"
          maxLength={40}
          defaultValue={shipment?.referenceNumber ?? ""}
          className={formInputClass}
        />
        <FieldError name="referenceNumber" />
      </label>

      <label className="block">
        <span className={label}>{t("goods_description")}</span>
        <input
          name="goodsDescription"
          maxLength={200}
          defaultValue={shipment?.goodsDescription ?? ""}
          className={formInputClass}
        />
        <FieldError name="goodsDescription" />
      </label>

      <label className="block">
        <span className={label}>{t("loading_location")}</span>
        <input
          name="loadingLocation"
          maxLength={120}
          defaultValue={shipment?.loadingLocation ?? ""}
          className={formInputClass}
        />
        <FieldError name="loadingLocation" />
      </label>

      <label className="block">
        <span className={label}>{t("delivery_location")}</span>
        <input
          name="deliveryLocation"
          maxLength={120}
          defaultValue={shipment?.deliveryLocation ?? ""}
          className={formInputClass}
        />
        <FieldError name="deliveryLocation" />
      </label>

      <button
        type="submit"
        className="min-h-14 w-full rounded-xl bg-blue-700 px-5 text-lg font-semibold text-white shadow-sm hover:bg-blue-800"
      >
        {t(submitLabelKey)}
      </button>

      <div>
        <Link
          href={cancelHref}
          className="inline-flex min-h-12 items-center rounded-xl border-2 border-slate-300 bg-white px-5 text-base font-semibold text-slate-800"
        >
          {t("back_to_shipments")}
        </Link>
      </div>
    </CheckForm>
  );
}

/** One row per person: two contact records with the same phone show once. */
export function onePerPerson(contacts: ContactWithCounts[]): ContactWithCounts[] {
  const seen = new Map<string, ContactWithCounts>();
  for (const contact of contacts) {
    const key =
      (contact.phoneNormalized || contact.phone || contact.name).replace(/\D/g, "") ||
      contact.name;
    const current = seen.get(key);
    if (!current || (contact.shipmentCount ?? 0) > (current.shipmentCount ?? 0)) {
      seen.set(key, contact);
    }
  }
  return [...seen.values()];
}
