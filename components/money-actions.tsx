"use client";

/**
 * The two money buttons.
 *
 * Desktop: they jump to the two forms lower on the page.
 * Phone: they open the matching form in a sheet, so the page stays short.
 */

import { useState } from "react";
import { MoneyForm, type MoneyShipmentOption } from "@/components/money-form";
import { Icon } from "@/components/icon";
import { Sheet, W } from "@/components/finance-ui";
import { btnPrimary, btnSecondary } from "@/lib/finance/ui-classes";
import { recordPaymentAction } from "@/app/finance/data-actions";

export function MoneyActions({
  toReceive,
  toPay,
  initialOpen = null,
  defaultInId,
  defaultOutId,
}: {
  toReceive: MoneyShipmentOption[];
  toPay: MoneyShipmentOption[];
  initialOpen?: "in" | "out" | null;
  defaultInId?: string;
  defaultOutId?: string;
}) {
  const [open, setOpen] = useState<"in" | "out" | null>(initialOpen);

  return (
    <>
      <div className="hidden gap-2 lg:flex">
        <a href="#forms" className={btnSecondary}>
          <Icon name="arrowUp" size={18} />
          <W k="record_payment" />
        </a>
        <a href="#forms" className={btnPrimary}>
          <Icon name="arrowDown" size={18} />
          <W k="record_receipt" />
        </a>
      </div>

      <div className="flex flex-wrap gap-2 lg:hidden">
        <button type="button" onClick={() => setOpen("out")} className={btnSecondary}>
          <Icon name="arrowUp" size={18} />
          <W k="record_payment" />
        </button>
        <button type="button" onClick={() => setOpen("in")} className={btnPrimary}>
          <Icon name="arrowDown" size={18} />
          <W k="record_receipt" />
        </button>
      </div>

      {open === "out" ? (
        <Sheet titleKey="money_paid" onClose={() => setOpen(null)}>
          <MoneyForm
            direction="money_out"
            shipments={toPay}
            action={recordPaymentAction}
            tone="out"
            defaultShipmentId={defaultOutId}
          />
        </Sheet>
      ) : null}

      {open === "in" ? (
        <Sheet titleKey="money_received" onClose={() => setOpen(null)}>
          <MoneyForm
            direction="money_in"
            shipments={toReceive}
            action={recordPaymentAction}
            tone="in"
            defaultShipmentId={defaultInId}
          />
        </Sheet>
      ) : null}
    </>
  );
}
