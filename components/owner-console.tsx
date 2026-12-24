import type { ReactNode } from "react";
import type { CompanyStatus } from "@/lib/admin/console";

const STATUS_CLASSES: Record<CompanyStatus, string> = {
  Active: "border-green-700 bg-green-100 text-green-900",
  "Going quiet": "border-amber-600 bg-amber-100 text-amber-900",
  Dormant: "border-red-700 bg-red-100 text-red-900",
  "Never used": "border-stone-400 bg-stone-200 text-stone-800",
};

/** Plain one-word status, large enough to read at a glance. */
export function AdminStatus({ status }: { status: CompanyStatus }) {
  return (
    <span className={`inline-block rounded-full border-2 px-3 py-1 text-base font-semibold ${STATUS_CLASSES[status]}`}>
      {status}
    </span>
  );
}

export function shortDate(value: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleDateString("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function shortDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return date.toLocaleString("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function daysQuiet(lastSeenAt: string): number {
  const seen = new Date(lastSeenAt).getTime();
  if (Number.isNaN(seen)) return 0;
  return Math.max(0, Math.floor((Date.now() - seen) / 86_400_000));
}

export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d+]/g, "")}`;
}

export function BigNumber({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="rounded-2xl border-2 border-stone-200 bg-white px-4 py-5">
      <p className="text-lg font-semibold text-stone-700">{label}</p>
      <p className="tabular mt-1 text-5xl font-bold leading-none text-[#14532D]">{value}</p>
      <p className="mt-2 text-base text-stone-600">{hint}</p>
    </div>
  );
}

/** Plain text for a paid-until date, with the days left beside it. */
export function paidUntilLabel(paidUntil: string | null): string {
  if (!paidUntil) return "No paid-until date";
  const end = new Date(`${paidUntil.slice(0, 10)}T23:59:59`);
  if (Number.isNaN(end.getTime())) return "No paid-until date";
  const days = Math.ceil((end.getTime() - Date.now()) / 86_400_000);
  if (days < 0) return "Paid-until date has passed";
  if (days === 0) return "Ends today";
  return `${days} ${days === 1 ? "day" : "days"} left`;
}

/** 30 small columns. One filled column for each day the app was opened. */
export function UsageColumns({
  days,
  opened,
}: {
  days: string[];
  opened: boolean[];
}) {
  return (
    <div className="flex w-full items-end gap-[2px]" role="img"
      aria-label={`${opened.filter(Boolean).length} of ${days.length} days opened`}
    >
      {days.map((day, index) => (
        <span
          key={day}
          title={day}
          className={`h-6 min-w-0 flex-1 rounded-[2px] ${opened[index] ? "bg-[#14532D]" : "bg-stone-200"}`}
        />
      ))}
    </div>
  );
}

export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border-2 border-stone-200 bg-white">
      <h2 className="border-b-2 border-stone-100 px-4 py-3 text-xl font-bold">{title}</h2>
      {children}
    </section>
  );
}
