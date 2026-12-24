"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useLang } from "@/components/lang-provider";
import { word } from "@/lib/finance/words";
import { money } from "@/lib/finance/amount";
import { Icon } from "@/components/icon";
import { btnPrimary, btnSecondary } from "@/lib/finance/ui-classes";

/** One translated word. */
export function W({ k }: { k: string }) {
  const { lang } = useLang();
  return <>{word(k, lang)}</>;
}

/** Translator for a client component. */
export function useW() {
  const { lang } = useLang();
  return (k: string) => word(k, lang);
}


/** Page title, one grey line and the actions on the right. */
export function PageHeader({
  titleKey,
  subKey,
  actions,
}: {
  titleKey: string;
  subKey?: string;
  actions?: ReactNode;
}) {
  const w = useW();
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[28px] font-bold leading-tight text-[#0F172A] sm:text-[30px]">
          {w(titleKey)}
        </h1>
        {subKey ? <p className="mt-1 text-base text-[#64748B]">{w(subKey)}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
    </div>
  );
}

/** A white card with a light border. */
export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-xl border border-[#E2E8F0] bg-white ${className}`}>{children}</div>
  );
}

/** Card with a title line and an optional link on the right. */
export function SectionCard({
  titleKey,
  action,
  children,
  className = "",
  padded = true,
}: {
  titleKey: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  padded?: boolean;
}) {
  const w = useW();
  return (
    <Card className={className}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E8F0] px-5 py-4">
        <h2 className="text-xl font-bold text-[#0F172A]">{w(titleKey)}</h2>
        {action}
      </div>
      <div className={padded ? "px-5 py-4" : ""}>{children}</div>
    </Card>
  );
}

const TONES = {
  green: "text-[#047857]",
  red: "text-[#B91C1C]",
  navy: "text-[#0F172A]",
} as const;

/** One number with a small label and a small icon. */
export function SummaryCard({
  labelKey,
  value,
  hint,
  icon,
  tone = "navy",
}: {
  labelKey: string;
  value: string;
  hint?: ReactNode;
  icon?: string;
  tone?: keyof typeof TONES;
}) {
  const w = useW();
  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-4">
      <div className="flex items-start justify-between gap-2">
        <span className="text-base font-medium text-[#64748B]">{w(labelKey)}</span>
        {icon ? <Icon name={icon} size={18} className="shrink-0 text-[#94A3B8]" /> : null}
      </div>
      <p className={`tabular mt-1 text-[28px] font-bold leading-tight ${TONES[tone]}`}>{value}</p>
      {hint ? <p className="mt-1 text-[15px] text-[#64748B]">{hint}</p> : null}
    </div>
  );
}

const PILL: Record<string, { bg: string; text: string; key: string }> = {
  draft: { bg: "bg-[#E2E8F0]", text: "text-[#334155]", key: "st_draft" },
  in_transit: { bg: "bg-[#DBEAFE]", text: "text-[#1E40AF]", key: "st_in_transit" },
  delivered: { bg: "bg-[#E2E8F0]", text: "text-[#334155]", key: "st_delivered" },
  completed: { bg: "bg-[#D1FAE5]", text: "text-[#065F46]", key: "st_completed" },
  cancelled: { bg: "bg-[#F1F5F9]", text: "text-[#64748B]", key: "st_cancelled" },
  pending: { bg: "bg-[#FEF3C7]", text: "text-[#78350F]", key: "st_pending" },
  settled: { bg: "bg-[#D1FAE5]", text: "text-[#065F46]", key: "st_settled" },
  received: { bg: "bg-[#D1FAE5]", text: "text-[#065F46]", key: "st_received" },
  paid: { bg: "bg-[#FEE2E2]", text: "text-[#991B1B]", key: "st_paid" },
  repairs: { bg: "bg-[#E2E8F0]", text: "text-[#334155]", key: "st_repairs" },
  tolls: { bg: "bg-[#DBEAFE]", text: "text-[#1E40AF]", key: "st_tolls" },
  other: { bg: "bg-[#F1F5F9]", text: "text-[#475569]", key: "st_other" },
  available: { bg: "bg-[#D1FAE5]", text: "text-[#065F46]", key: "st_available" },
  on_trip: { bg: "bg-[#DBEAFE]", text: "text-[#1E40AF]", key: "st_on_trip" },
};

/** A soft pill with a translated status word. */
export function StatusPill({ status }: { status: string }) {
  const w = useW();
  const style = PILL[status] ?? { bg: "bg-[#F1F5F9]", text: "text-[#475569]", key: "st_other" };
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-3 py-1 text-[15px] font-semibold ${style.bg} ${style.text}`}
    >
      {w(style.key)}
    </span>
  );
}

/** Money or a green "Settled" mark. Never both. */
export function MoneyOrSettled({
  paise,
  tone,
}: {
  paise: number;
  tone: "receive" | "pay";
}) {
  const w = useW();
  if (paise <= 0) {
    return (
      <span className="inline-flex items-center gap-1 text-[15px] font-semibold text-[#047857]">
        <Icon name="check" size={16} />
        {w("settled")}
      </span>
    );
  }
  return (
    <span
      className={`tabular text-base font-semibold ${
        tone === "receive" ? "text-[#047857]" : "text-[#B91C1C]"
      }`}
    >
      ₹{money(paise)}
    </span>
  );
}

/** Chips that switch a list, each one a real link. */
export function TabLink({
  href,
  active,
  children,
}: {
  href: string;
  active: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`inline-flex min-h-[40px] items-center rounded-lg px-3 text-base font-semibold ${
        active
          ? "bg-[#1D4ED8] text-white"
          : "border border-[#CBD5E1] bg-white text-[#334155] hover:bg-[#F8FAFC]"
      }`}
    >
      {children}
    </Link>
  );
}

export function EmptyLine({ k }: { k: string }) {
  const w = useW();
  return <p className="py-3 text-base text-[#64748B]">{w(k)}</p>;
}

/** A search field that submits the page form. */
export function SearchField({
  name,
  value,
  placeholderKey,
  label,
}: {
  name: string;
  value?: string;
  placeholderKey: string;
  label: string;
}) {
  const w = useW();
  return (
    <div className="relative min-w-0 flex-1">
      <Icon
        name="search"
        size={18}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]"
      />
      <input
        name={name}
        defaultValue={value}
        placeholder={w(placeholderKey)}
        aria-label={label}
        className="min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white pl-10 pr-3 text-base text-[#0F172A] outline-none focus:border-[#1D4ED8]"
      />
    </div>
  );
}

/**
 * On a desktop the children show in the row. On a phone they hide behind one
 * "Filter" button that opens a sheet.
 */
export function FilterWrap({ children }: { children: ReactNode }) {
  const w = useW();
  const [open, setOpen] = useState(false);
  return (
    <>
      {open ? null : (
        <div className="hidden lg:flex lg:flex-wrap lg:items-center lg:gap-2">{children}</div>
      )}
      <button type="button" onClick={() => setOpen(true)} className={`${btnSecondary} lg:hidden`}>
        <Icon name="filter" size={18} />
        {w("filter")}
      </button>
      {open ? (
        <Sheet titleKey="filters" onClose={() => setOpen(false)}>
          <div className="flex flex-col gap-3">{children}</div>
          <button
            type="button"
            onClick={(e) => {
              const form = e.currentTarget.closest("form");
              if (form) form.requestSubmit();
              else setOpen(false);
            }}
            className={`${btnPrimary} mt-4 w-full`}
          >
            {w("apply")}
          </button>
        </Sheet>
      ) : null}
    </>
  );
}

/** A bottom sheet on a phone, a centred panel on a desktop. */
export function Sheet({
  titleKey,
  onClose,
  children,
}: {
  titleKey: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const w = useW();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4">
      <div
        className="absolute inset-0"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={w(titleKey)}
        className="relative z-[70] max-h-[85vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:max-w-md sm:rounded-2xl"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-xl font-bold text-[#0F172A]">{w(titleKey)}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={w("close")}
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-[#64748B] hover:bg-[#F1F5F9]"
          >
            <Icon name="close" size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Desktop table header row. */
export function TableHead({ cols }: { cols: string[] }) {
  const w = useW();
  return (
    <thead>
      <tr className="border-b border-[#E2E8F0] text-left">
        {cols.map((c, i) => (
          <th
            key={c + i}
            className="py-3 pr-4 text-[15px] font-semibold text-[#64748B] last:pr-0"
          >
            {w(c)}
          </th>
        ))}
      </tr>
    </thead>
  );
}

/** A two-line row for phones: title, small second line, amount on the right. */
export function PhoneRow({
  href,
  title,
  lines,
  right,
}: {
  href?: string;
  title: ReactNode;
  lines?: ReactNode;
  right?: ReactNode;
}) {
  const body = (
    <div className="flex items-start justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="break-words text-base font-semibold text-[#0F172A]">{title}</p>
        {lines ? <div className="mt-0.5 text-[15px] text-[#64748B]">{lines}</div> : null}
      </div>
      {right ? <div className="shrink-0 text-right">{right}</div> : null}
    </div>
  );
  if (!href) return body;
  return (
    <Link href={href} className="block hover:bg-[#F8FAFC]">
      {body}
    </Link>
  );
}
