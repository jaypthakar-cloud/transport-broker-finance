"use client";

import { useState } from "react";
import { formatMoney } from "@/lib/finance/ui";
import { useLangText } from "@/components/t";
import { CheckForm, FieldError } from "@/components/form-check";
import { todayIso } from "@/lib/format";

export interface MoneyShipmentOption {
  id: string;
  referenceNumber: string;
  name: string;
  outstandingPaise: number;
  contactId?: string;
}

export function MoneyForm({
  direction,
  shipments,
  action,
  tone,
  defaultShipmentId,
}: {
  direction: "money_in" | "money_out";
  shipments: MoneyShipmentOption[];
  action: (formData: FormData) => void;
  tone: "in" | "out";
  defaultShipmentId?: string;
}) {
  const text = useLangText();
  const [key] = useState(() => Math.random().toString(36).slice(2));

  const field = "mt-1 min-h-[48px] w-full rounded-lg border border-slate-300 bg-white px-3 text-base text-slate-900";
  const label = "flex flex-col gap-1 text-base font-semibold text-slate-800";

  return (
    <CheckForm
      action={action}
      className="flex flex-col gap-3"
      rules={{
        // Nothing here is mandatory. A blank amount is zero; a blank date is
        // today. Only a value that cannot become a date is refused.
        paymentDate: { date: true },
      }}
    >
      <input type="hidden" name="direction" value={direction} />
      <input type="hidden" name="idempotencyKey" value={key} />

      <label className={label}>
        {text("Shipment", "भाड़ा", "ભાડું")}
        <select name="shipmentId" defaultValue={defaultShipmentId ?? ""} className={field}>
          <option value="">
            {text("No trip", "कोई भाड़ा नहीं", "કોઈ ભાડું નહીં")}
          </option>
          {shipments.map((shipment) => (
            <option key={shipment.id} value={shipment.id}>
              {shipment.referenceNumber} · {shipment.name} · {formatMoney(shipment.outstandingPaise)}{" "}
              {text("due", "बाकी", "બાકી")}
            </option>
          ))}
        </select>
        <FieldError name="shipmentId" />
      </label>

      <label className={label}>
        {text("Amount (₹)", "राशि (₹)", "રકમ (₹)")}
        <input
          name="amount"
          type="number"
          min="0"
          step="0.01"
          inputMode="decimal"
          placeholder="25000"
          className={field}
        />
        <FieldError name="amount" />
      </label>

      <label className={label}>
        {text("Payment date", "भुगतान तारीख", "ચુકવણી તારીખ")}
        <input name="paymentDate" type="date" defaultValue={todayIso()} className={field} />
        <FieldError name="paymentDate" />
      </label>

      <label className={label}>
        {text("Notes", "नोट", "નોંધ")}
        <input name="notes" maxLength={1000} className={field} />
      </label>

      <button
        type="submit"
        className={`min-h-[52px] rounded-lg px-4 text-lg font-bold text-white ${
          tone === "in" ? "bg-blue-700 hover:bg-blue-800" : "bg-red-700 hover:bg-red-800"
        }`}
      >
        {text("Record payment", "भुगतान दर्ज करें", "ચુકવણી નોંધો")}
      </button>
    </CheckForm>
  );
}
