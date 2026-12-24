import Link from "next/link";
import type { ReactNode } from "react";
import { formatMoney } from "@/lib/finance/ui";

/**
 * Four money meanings, four colours. Never mixed into one "balance".
 *   blue   = money to receive (dealer owes us)
 *   red    = money to pay (we owe the truck owner)
 *   green  = money received
 *   orange = money paid
 */
export type MoneyTone = "receive" | "pay" | "received" | "paid";

const TONE: Record<
  MoneyTone,
  { label: string; box: string; amount: string; hint: string }
> = {
  receive: {
    label: "To receive",
    box: "border-blue-300 bg-blue-50",
    amount: "text-blue-900",
    hint: "text-blue-800",
  },
  pay: {
    label: "To pay",
    box: "border-red-300 bg-red-50",
    amount: "text-red-900",
    hint: "text-red-800",
  },
  received: {
    label: "Received",
    box: "border-emerald-300 bg-emerald-50",
    amount: "text-emerald-900",
    hint: "text-emerald-800",
  },
  paid: {
    label: "Paid",
    box: "border-orange-300 bg-orange-50",
    amount: "text-orange-900",
    hint: "text-orange-800",
  },
};

export function MoneyCard({
  tone,
  label,
  amountPaise,
  hint,
  href,
  action,
}: {
  tone: MoneyTone;
  label?: string;
  amountPaise: number;
  hint?: ReactNode;
  href?: string;
  action?: ReactNode;
}) {
  const style = TONE[tone];
  const body = (
    <div className={`h-full rounded-2xl border-2 p-4 ${style.box}`}>
      <p className="text-sm font-semibold uppercase tracking-wide text-slate-700">{label || style.label}</p>
      <p className={`tabular mt-2 text-3xl font-bold leading-tight sm:text-4xl ${style.amount}`}>
        {formatMoney(amountPaise)}
      </p>
      {hint ? <p className={`mt-2 text-sm ${style.hint}`}>{hint}</p> : null}
    </div>
  );

  return (
    <div className="relative h-full">
      {href ? (
        <Link href={href} className="block h-full rounded-2xl focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-200">
          {body}
        </Link>
      ) : (
        body
      )}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

/** A single money line, used in lists. Keeps the same colour language. */
export function MoneyAmount({
  tone,
  amountPaise,
  size = "md",
}: {
  tone: MoneyTone;
  amountPaise: number;
  size?: "sm" | "md" | "lg";
}) {
  const color =
    tone === "receive"
      ? "text-blue-700"
      : tone === "pay"
        ? "text-red-700"
        : tone === "received"
          ? "text-emerald-700"
          : "text-orange-700";
  const sizeClass = size === "lg" ? "text-2xl" : size === "sm" ? "text-sm" : "text-base";
  return <span className={`tabular font-semibold ${sizeClass} ${color}`}>{formatMoney(amountPaise)}</span>;
}
