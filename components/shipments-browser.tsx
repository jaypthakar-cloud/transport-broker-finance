"use client";

import { useState } from "react";
import Link from "next/link";
import { Icon } from "@/components/icon";
import { L } from "@/components/t";
import {
  EmptyLine,
  FilterWrap,
  MoneyOrSettled,
  StatusPill,
  TabLink,
  W,
  useW,
} from "@/components/finance-ui";
import { money, signedMoney, tripProfitPaise } from "@/lib/finance/amount";
import { tripsToCsv } from "@/lib/finance/export-format";
import { useLang } from "@/components/lang-provider";
import type { ShipmentListItem } from "@/lib/finance/shipments";

export interface ShipmentTab {
  key: string;
  label: string;
  count: number;
  href: string;
}

function day(value: string, lang: "en" | "hi" | "gu"): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString(lang === "hi" ? "hi-IN" : lang === "gu" ? "gu-IN" : "en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
  });
}

/** Search box, filters and trip rows. Typing filters the rows at once. */
export function ShipmentsBrowser({
  items,
  initialQuery,
  status,
  period,
  tabs,
  total,
}: {
  items: ShipmentListItem[];
  initialQuery: string;
  status: string;
  period: string;
  tabs: ShipmentTab[];
  total: number;
}) {
  const w = useW();
  const { lang } = useLang();
  const [query, setQuery] = useState(initialQuery);

  const needle = query.trim().toLowerCase();
  const compact = needle.replace(/[^a-z0-9]/g, "");
  const filtered =
    needle === ""
      ? items
      : items.filter((s) => {
          const hay = [
            s.referenceNumber,
            s.dealerName,
            s.truckOwnerName,
            s.truckRegistration,
            s.goodsDescription ?? "",
            s.loadingLocation ?? "",
            s.deliveryLocation ?? "",
          ]
            .join(" ")
            .toLowerCase();
          if (hay.includes(needle)) return true;
          if (!compact) return false;
          const truck = s.truckRegistration.toLowerCase().replace(/[^a-z0-9]/g, "");
          return truck.includes(compact);
        });

  const clear = () => {
    setQuery("");
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.searchParams.has("q")) {
        url.searchParams.delete("q");
        const rest = url.searchParams.toString();
        window.history.replaceState(null, "", url.pathname + (rest ? `?${rest}` : ""));
      }
    }
  };

  const downloadExcel = () => {
    const csv = `\uFEFF${tripsToCsv(filtered, lang)}`;
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const d = new Date();
    const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate(),
    ).padStart(2, "0")}`;
    const a = document.createElement("a");
    a.href = url;
    a.download = `trips-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white">
      <form className="flex flex-col gap-3 border-b border-[#E2E8F0] px-4 py-4 sm:px-5" role="search">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-stretch">
          <div className="relative min-w-0 flex-1">
            <Icon
              name="search"
              size={20}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#94A3B8]"
            />
            <input
              name="q"
              type="text"
              inputMode="search"
              enterKeyHint="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={w("search_trips")}
              aria-label={w("search")}
              autoComplete="off"
              className="min-h-[56px] w-full rounded-xl border-2 border-[#CBD5E1] bg-white pl-11 pr-14 text-lg text-[#0F172A] outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-blue-100"
            />
            {query ? (
              <button
                type="button"
                onClick={clear}
                aria-label={w("clear_search")}
                className="absolute right-1 top-1/2 flex h-12 w-12 -translate-y-1/2 items-center justify-center rounded-lg text-[#475569] hover:bg-[#F1F5F9]"
              >
                <Icon name="close" size={22} />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={downloadExcel}
            className="inline-flex min-h-[56px] w-full shrink-0 items-center justify-center rounded-xl bg-[#047857] px-6 text-lg font-bold text-white shadow-sm hover:bg-[#065F46] active:bg-[#064E3B] sm:w-auto"
          >
            {w("download_excel")}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <FilterWrap>
            <select
              name="status"
              defaultValue={status}
              onChange={(e) => e.currentTarget.form?.requestSubmit()}
              aria-label={w("status")}
              className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-base text-[#0F172A]"
            >
              <option value="">
                <W k="all_statuses" />
              </option>
              <option value="draft">
                <W k="st_draft" />
              </option>
              <option value="in_transit">
                <W k="st_in_transit" />
              </option>
              <option value="delivered">
                <W k="st_delivered" />
              </option>
              <option value="completed">
                <W k="st_completed" />
              </option>
              <option value="cancelled">
                <W k="st_cancelled" />
              </option>
            </select>
            <select
              name="period"
              defaultValue={period}
              onChange={(e) => e.currentTarget.form?.requestSubmit()}
              aria-label={w("period")}
              className="min-h-[44px] rounded-lg border border-[#CBD5E1] bg-white px-3 text-base text-[#0F172A]"
            >
              <option value="">
                <W k="all_word" />
              </option>
              <option value="month">
                <W k="this_month" />
              </option>
            </select>
          </FilterWrap>
          <button type="submit" className="sr-only">
            <W k="search" />
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {tabs.map((tab) => (
            <TabLink key={tab.key} href={tab.href} active={status === tab.key}>
              <W k={tab.label} /> {tab.count}
            </TabLink>
          ))}
        </div>
      </form>

      {items.length === 0 ? (
        <div className="px-5">
          <EmptyLine k="empty_shipments" />
        </div>
      ) : filtered.length === 0 ? (
        <p role="status" className="px-4 py-6 text-lg font-medium text-[#64748B] sm:px-5">
          {w("no_trips_found")}
        </p>
      ) : (
        <>
          <table className="hidden w-full lg:table">
            <thead>
              <tr className="border-b border-[#E2E8F0] text-left">
                {["shipment", "route", "customer_owner", "truck_driver", "return_load", "status", "to_receive", "to_pay", "edit"].map(
                  (k) => (
                    <th key={k} className="px-4 py-3 text-base font-semibold text-[#64748B]">
                      <W k={k} />
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {filtered.map((s) => (
                <tr key={s.id} className="border-b border-[#F1F5F9] last:border-0">
                  <td className="px-4 py-3">
                    <Link
                      href={`/finance/shipments/${s.id}`}
                      className="text-base font-semibold text-[#0F172A] underline decoration-[#CBD5E1] underline-offset-4 hover:text-[#1D4ED8]"
                    >
                      {s.referenceNumber}
                    </Link>
                    <p className="text-[15px] text-[#64748B]">{day(s.shipmentDate, lang)}</p>
                    {s.dieselPaise != null ? (
                      <p className="text-[15px] text-[#334155]">
                        <W k="diesel_word" /> ₹{money(s.dieselPaise)}
                      </p>
                    ) : null}
                    {(() => {
                      const profit = tripProfitPaise(s);
                      return profit != null ? (
                        <p
                          className={`text-[15px] font-semibold ${
                            profit < 0 ? "text-[#B91C1C]" : "text-[#047857]"
                          }`}
                        >
                          <W k="trip_profit" /> {signedMoney(profit)}
                        </p>
                      ) : null;
                    })()}
                  </td>
                  <td className="px-4 py-3 text-base text-[#334155]">
                    {s.loadingLocation && s.deliveryLocation ? (
                      <span className="inline-flex items-center gap-1">
                        {s.loadingLocation}
                        <Icon name="arrowRight" size={16} className="text-[#94A3B8]" />
                        {s.deliveryLocation}
                      </span>
                    ) : (
                      <span className="text-[#94A3B8]">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-base text-[#0F172A]">{s.dealerName}</p>
                    <p className="text-[15px] text-[#64748B]">{s.truckOwnerName}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-base text-[#334155]">{s.truckRegistration}</p>
                  </td>
                  <td className="px-4 py-3">
                    {s.returnLoad ? (
                      <span
                        className={`inline-flex rounded-full px-2.5 py-1 text-sm font-semibold ${
                          s.returnLoad === "booked"
                            ? "bg-[#ECFDF5] text-[#047857]"
                            : "bg-[#FEF3C7] text-[#92400E]"
                        }`}
                      >
                        <W k={s.returnLoad === "booked" ? "return_load_booked" : "return_load_empty"} />
                      </span>
                    ) : (
                      <span className="text-[#94A3B8]">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill status={s.status} />
                  </td>
                  <td className="px-4 py-3">
                    <MoneyOrSettled paise={s.balance.dealerOutstandingPaise} tone="receive" />
                  </td>
                  <td className="px-4 py-3">
                    <MoneyOrSettled paise={s.balance.truckOwnerOutstandingPaise} tone="pay" />
                  </td>
                  <td className="px-4 py-3">
                    <Link
                      href={`/finance/shipments/${s.id}`}
                      className="inline-flex min-h-[44px] items-center rounded-lg border border-[#CBD5E1] bg-white px-4 py-2 text-base font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                    >
                      <W k="edit" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <ul className="divide-y divide-[#F1F5F9] px-4 lg:hidden">
            {filtered.map((s) => (
              <li key={s.id} className="py-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-base font-bold text-[#0F172A]">{s.referenceNumber}</p>
                    <p className="text-[15px] text-[#64748B]">{day(s.shipmentDate, lang)}</p>
                  </div>
                  <StatusPill status={s.status} />
                </div>
                <p className="mt-1 break-words text-base text-[#334155]">
                  {s.loadingLocation && s.deliveryLocation
                    ? `${s.loadingLocation} → ${s.deliveryLocation}`
                    : ""}
                </p>
                <p className="break-words text-[15px] text-[#64748B]">
                  {s.dealerName} · {s.truckOwnerName}
                </p>
                <p className="text-[15px] text-[#64748B]">{s.truckRegistration}</p>
                {s.dieselPaise != null ? (
                  <p className="text-[15px] font-semibold text-[#334155]">
                    <W k="diesel_word" /> ₹{money(s.dieselPaise)}
                  </p>
                ) : null}
                {(() => {
                  const profit = tripProfitPaise(s);
                  return profit != null ? (
                    <p
                      className={`text-[15px] font-bold ${
                        profit < 0 ? "text-[#B91C1C]" : "text-[#047857]"
                      }`}
                    >
                      <W k="trip_profit" /> {signedMoney(profit)}
                    </p>
                  ) : null;
                })()}
                {s.returnLoad ? (
                  <p className="mt-1">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-1 text-sm font-semibold ${
                        s.returnLoad === "booked"
                          ? "bg-[#ECFDF5] text-[#047857]"
                          : "bg-[#FEF3C7] text-[#92400E]"
                      }`}
                    >
                      <W k={s.returnLoad === "booked" ? "return_load_booked" : "return_load_empty"} />
                    </span>
                  </p>
                ) : null}
                <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
                  <p className="text-[15px] text-[#64748B]">
                    <W k="to_receive" />{" "}
                    <MoneyOrSettled paise={s.balance.dealerOutstandingPaise} tone="receive" />
                  </p>
                  <p className="text-[15px] text-[#64748B]">
                    <W k="to_pay" />{" "}
                    <MoneyOrSettled paise={s.balance.truckOwnerOutstandingPaise} tone="pay" />
                  </p>
                </div>
                <Link
                  href={`/finance/shipments/${s.id}`}
                  className="mt-3 inline-flex min-h-[48px] w-full items-center justify-center rounded-lg border-2 border-[#CBD5E1] bg-white px-4 py-2 text-base font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  <W k="edit" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] px-4 py-3 text-base text-[#64748B] sm:px-5">
        <span>
          <W k="showing" /> {filtered.length} <W k="of_word" /> {total}
        </span>
        <span>
          <L en="Amounts in rupees" hi="रकम रुपये में" gu="રકમ રૂપિયામાં" />
        </span>
      </div>
    </div>
  );
}
