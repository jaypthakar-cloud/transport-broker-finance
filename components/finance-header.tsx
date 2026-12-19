"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { logoutAction } from "@/app/auth-actions";
import { useLang } from "@/components/lang-provider";
import { Icon } from "@/components/icon";
import { Sheet, useW } from "@/components/finance-ui";
import { word } from "@/lib/finance/words";
import type { Language } from "@/lib/finance/translations";

const LANG_LABEL: Record<Language, string> = {
  en: "English",
  hi: "हिंदी",
  gu: "ગુજરાતી",
};

/** Group and page name for the breadcrumb. */
const CRUMBS: Record<string, { group?: string; page: string }> = {
  "/finance": { page: "nav_dashboard" },
  "/finance/shipments": { group: "group_operations", page: "nav_shipments" },
  "/finance/shipments/new": { group: "group_operations", page: "new_shipment" },
  "/finance/trucks": { group: "group_operations", page: "nav_trucks" },
  "/finance/drivers": { group: "group_operations", page: "nav_drivers" },
  "/finance/money": { group: "group_money", page: "nav_money" },
  "/finance/expenses": { group: "group_money", page: "nav_expenses" },
  "/finance/expenses/new": { group: "group_money", page: "add_expense_title" },
  "/finance/transactions": { group: "group_money", page: "nav_transactions" },
  "/finance/summary": { group: "group_money", page: "nav_summary" },
  "/finance/dealers": { group: "group_parties", page: "nav_dealers" },
  "/finance/owners": { group: "group_parties", page: "nav_owners" },
  "/finance/people": { group: "group_parties", page: "nav_people" },
  "/finance/access": { group: "group_account", page: "nav_access" },
  "/finance/start": { group: "group_account", page: "my_profile" },
  "/finance/profile": { group: "group_account", page: "nav_profile_settings" },
};

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function FinanceHeader({
  orgName,
  personName,
  role,
}: {
  orgName: string;
  personName: string;
  role: string;
}) {
  const pathname = usePathname();
  const { lang, setLang } = useLang();
  const w = useW();
  const roleLabel = role === "owner" ? w("role_owner") : role === "staff" ? w("role_staff") : w("role_readonly");
  const [langOpen, setLangOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);

  const crumb =
    CRUMBS[pathname] ??
    (pathname.startsWith("/finance/expenses/")
      ? { group: "group_money", page: "nav_expenses" }
      : pathname.startsWith("/finance/shipments/")
        ? { group: "group_operations", page: "edit_trip_title" }
        : pathname.startsWith("/finance/people/")
          ? { group: "group_parties", page: "nav_people" }
          : { page: "nav_dashboard" });

  const choose = (code: Language) => setLang(code);

  return (
    <header className="sticky top-0 z-30 border-b border-[#E2E8F0] bg-white">
      <div className="flex min-h-[56px] items-center justify-between gap-3 px-4 sm:px-6">
        {/* Phone brand and desktop breadcrumb */}
        <div className="flex min-w-0 items-center gap-3">
          <Link href="/finance" className="flex items-center gap-2 lg:hidden">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#1D4ED8] text-white">
              <Icon name="trucks" size={20} />
            </span>
            <span className="text-base font-extrabold tracking-[0.08em] text-[#0F172A]">HISAAB</span>
          </Link>

          <nav aria-label={w("breadcrumb")} className="hidden min-w-0 items-center gap-2 lg:flex">
            <span className="truncate text-base text-[#64748B]">{orgName}</span>
            {crumb.group ? (
              <>
                <Icon name="chevronRight" size={16} className="shrink-0 text-[#94A3B8]" />
                <span className="truncate text-base text-[#64748B]">{w(crumb.group)}</span>
              </>
            ) : null}
            <Icon name="chevronRight" size={16} className="shrink-0 text-[#94A3B8]" />
            <span className="truncate text-base font-semibold text-[#0F172A]">{w(crumb.page)}</span>
          </nav>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {/* Language: one clear word and a chevron */}
          <button
            type="button"
            onClick={() => {
              setUserOpen(false);
              setLangOpen(true);
            }}
            aria-haspopup="dialog"
            aria-label={w("language")}
            className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-3 text-base font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
          >
            <span>{LANG_LABEL[lang]}</span>
            <Icon name="chevronDown" size={16} className="text-[#64748B]" />
          </button>

          {/* The signed-in person */}
          <button
            type="button"
            onClick={() => {
              setLangOpen(false);
              setUserOpen(true);
            }}
            aria-haspopup="dialog"
            aria-label={personName}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg px-1 hover:bg-[#F8FAFC]"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#DBEAFE] text-[15px] font-bold text-[#1E40AF]">
              {initials(personName)}
            </span>
            <span className="hidden min-w-0 text-left sm:block">
              <span className="block max-w-[140px] truncate text-base font-semibold leading-tight text-[#0F172A]">
                {personName}
              </span>
              <span className="block text-[13px] leading-tight text-[#64748B]">{roleLabel}</span>
            </span>
            <Icon name="chevronDown" size={16} className="hidden text-[#64748B] sm:block" />
          </button>
        </div>
      </div>

      {langOpen ? (
        <Sheet titleKey="language" onClose={() => setLangOpen(false)}>
          <div className="flex flex-col gap-2">
            {(["en", "hi", "gu"] as Language[]).map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => {
                  choose(code);
                  setLangOpen(false);
                }}
                className={`flex min-h-[52px] items-center justify-between rounded-lg border px-4 text-lg ${
                  lang === code
                    ? "border-[#1D4ED8] bg-[#EFF6FF] font-semibold text-[#1E40AF]"
                    : "border-[#E2E8F0] bg-white text-[#0F172A]"
                }`}
              >
                <span>{LANG_LABEL[code]}</span>
                {lang === code ? <Icon name="check" size={20} /> : null}
              </button>
            ))}
          </div>
        </Sheet>
      ) : null}

      {userOpen ? (
        <Sheet titleKey="my_profile" onClose={() => setUserOpen(false)}>
          <div className="mb-4 flex items-center gap-3 border-b border-[#E2E8F0] pb-4">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#DBEAFE] text-lg font-bold text-[#1E40AF]">
              {initials(personName)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-lg font-bold text-[#0F172A]">{personName}</p>
              <p className="truncate text-base text-[#64748B]">{orgName}</p>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Link
              href="/finance/profile"
              onClick={() => setUserOpen(false)}
              className="flex min-h-[52px] items-center gap-3 rounded-lg px-2 text-lg text-[#0F172A] hover:bg-[#F1F5F9]"
            >
              <Icon name="owners" size={22} className="text-[#475569]" />
              {w("my_profile")}
            </Link>
            <p className="px-2 pt-2 text-base font-semibold text-[#64748B]">{w("language")}</p>
            <div className="flex flex-wrap gap-2 px-2">
              {(["en", "hi", "gu"] as Language[]).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => choose(code)}
                  className={`min-h-[44px] rounded-lg border px-3 text-base ${
                    lang === code
                      ? "border-[#1D4ED8] bg-[#EFF6FF] font-semibold text-[#1E40AF]"
                      : "border-[#E2E8F0] bg-white text-[#0F172A]"
                  }`}
                >
                  {LANG_LABEL[code]}
                </button>
              ))}
            </div>
            <form action={logoutAction} className="pt-2">
              <button
                type="submit"
                className="flex min-h-[52px] w-full items-center gap-3 rounded-lg px-2 text-lg font-semibold text-[#B91C1C] hover:bg-[#FEF2F2]"
              >
                <Icon name="logout" size={22} />
                {w("sign_out")}
              </button>
            </form>
          </div>
        </Sheet>
      ) : null}
    </header>
  );
}
