"use client";

import { useLang } from "@/components/lang-provider";
import { Icon } from "@/components/icon";
import { word } from "@/lib/finance/words";
import { money } from "@/lib/finance/amount";

/** Country code 91 for a 10 digit Indian mobile number; other numbers stay as typed. */
export function whatsappNumber(phone: string): string {
  let digits = phone.replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  if (digits.length === 10) digits = `91${digits}`;
  return digits;
}

/**
 * A button that opens WhatsApp with a short ready message in the chosen
 * language. With a saved phone number it opens that chat. Without one it opens
 * WhatsApp with the message only, so the user picks the contact.
 */
export function WhatsAppButton({
  kind,
  companyName,
  phone,
  name,
  reference,
  toGetPaise,
  toPayPaise,
  receivedPaise,
  paidPaise,
}: {
  kind: "trip" | "dealer" | "owner";
  companyName: string;
  phone?: string;
  name?: string;
  reference?: string;
  toGetPaise?: number;
  toPayPaise?: number;
  receivedPaise?: number;
  paidPaise?: number;
}) {
  const { lang } = useLang();
  const w = (key: string) => word(key, lang);

  const parts: string[] = [`HISAAB: ${companyName}.`];
  if (kind === "trip") {
    parts.push(`${w("trip_word")} ${reference ?? ""}.`);
  } else if (name) {
    parts.push(`${name}.`);
  }
  let amounts = 0;
  if ((toGetPaise ?? 0) > 0) {
    parts.push(`${w("to_receive")} ₹${money(toGetPaise!)}.`);
    amounts += 1;
  }
  if ((toPayPaise ?? 0) > 0) {
    parts.push(`${w("to_pay")} ₹${money(toPayPaise!)}.`);
    amounts += 1;
  }
  if ((receivedPaise ?? 0) > 0) {
    parts.push(`${w("received")} ₹${money(receivedPaise!)}.`);
    amounts += 1;
  }
  if ((paidPaise ?? 0) > 0) {
    parts.push(`${w("paid")} ₹${money(paidPaise!)}.`);
    amounts += 1;
  }
  if (amounts === 0) parts.push(`${w("settled")}.`);

  const message = parts.join(" ");
  const number = phone ? whatsappNumber(phone) : "";
  const href = `https://wa.me/${number}?text=${encodeURIComponent(message)}`;

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-lg border-2 border-[#128C7E] bg-[#ECFDF5] px-4 py-2 text-base font-semibold text-[#075E54] hover:bg-[#D1FAE5] lg:min-h-[44px] lg:w-auto"
    >
      <Icon name="whatsapp" size={20} />
      {w("whatsapp_send")}
    </a>
  );
}
