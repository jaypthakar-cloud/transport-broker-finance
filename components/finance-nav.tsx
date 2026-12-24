"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useLang } from "@/components/lang-provider";
import { Icon } from "@/components/icon";
import { Sheet, useW } from "@/components/finance-ui";
import { word } from "@/lib/finance/words";

interface Item {
  href: string;
  key: string;
  icon: string;
}

interface Group {
  key: string;
  items: Item[];
}

/** English-only links for pages outside the broker product. */
export interface ExtraItem {
  href: string;
  label: string;
  icon: string;
}

/** Every link opens a real page. Nothing here is a placeholder. */
const GROUPS: Group[] = [
  { key: "group_dashboard", items: [{ href: "/finance", key: "nav_dashboard", icon: "grid" }] },
  {
    key: "group_operations",
    items: [
      { href: "/finance/shipments", key: "nav_shipments", icon: "shipments" },
      { href: "/finance/trucks", key: "nav_trucks", icon: "trucks" },
      { href: "/finance/drivers", key: "nav_drivers", icon: "users" },
    ],
  },
  {
    key: "group_money",
    items: [
      { href: "/finance/money", key: "nav_money", icon: "money" },
      { href: "/finance/expenses", key: "nav_expenses", icon: "receipt" },
      { href: "/finance/transactions", key: "nav_transactions", icon: "list" },
      { href: "/finance/summary", key: "nav_summary", icon: "chart" },
    ],
  },
  {
    key: "group_parties",
    items: [
      { href: "/finance/dealers", key: "nav_dealers", icon: "store" },
      { href: "/finance/owners", key: "nav_owners", icon: "owners" },
      { href: "/finance/people", key: "nav_people", icon: "users" },
    ],
  },
  {
    key: "group_account",
    items: [
      { href: "/finance/access", key: "nav_access", icon: "shield" },
      { href: "/finance/profile", key: "nav_profile_settings", icon: "settings" },
    ],
  },
];

/** Bottom bar on phones. "More" opens the rest. */
const PHONE_ITEMS: Item[] = [
  { href: "/finance", key: "nav_home_phone", icon: "home" },
  { href: "/finance/shipments", key: "nav_shipments", icon: "shipments" },
  { href: "/finance/money", key: "nav_money", icon: "money" },
  { href: "/finance/trucks", key: "nav_trucks", icon: "trucks" },
];

function active(pathname: string, href: string): boolean {
  if (href === "/finance") return pathname === "/finance";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** The dark rail on a desktop. It stays still; only the main column scrolls. */
export function FinanceSidebar({ orgName, isOwner = true, extraItems }: { orgName: string; isOwner?: boolean; extraItems?: ExtraItem[] }) {
  const pathname = usePathname();
  const { lang } = useLang();
  const [collapsed, setCollapsed] = useCollapsed();

  return (
    <aside
      className={`hidden shrink-0 flex-col justify-between overflow-y-auto bg-[#0F172A] py-5 lg:flex lg:h-screen ${
        collapsed ? "w-[84px] px-3" : "w-[272px] px-4"
      }`}
    >
      <div>
        <Link href="/finance" className="flex items-center gap-3 px-2" title={orgName}>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1D4ED8] text-white">
            <Icon name="trucks" size={24} />
          </span>
          {collapsed ? null : (
            <span className="block text-xl font-extrabold tracking-[0.12em] text-white">HISAAB</span>
          )}
        </Link>

        <nav aria-label={word("main_nav", lang)} className="mt-6 flex flex-col gap-5">
          {GROUPS.map((group) => (
            <div key={group.key}>
              {collapsed ? (
                <div className="mx-2 mb-2 h-px bg-[#1E293B]" />
              ) : (
                <p className="px-3 pb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#94A3B8]">
                  {word(group.key, lang)}
                </p>
              )}
              <ul className="flex flex-col gap-1">
                {group.items.filter((item) => isOwner || item.key !== "nav_access").map((item) => {
                  const isActive = active(pathname, item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        title={collapsed ? word(item.key, lang) : undefined}
                        aria-current={isActive ? "page" : undefined}
                        className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-base ${
                          collapsed ? "justify-center" : ""
                        } ${
                          isActive
                            ? "bg-[#1D4ED8] font-semibold text-white"
                            : "text-[#94A3B8] hover:bg-[#1E293B] hover:text-white"
                        }`}
                      >
                        <Icon name={item.icon} size={20} className="shrink-0" />
                        {collapsed ? null : <span className="truncate">{word(item.key, lang)}</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}

          {extraItems?.length ? (
            <div>
              {collapsed ? <div className="mx-2 mb-2 h-px bg-[#1E293B]" /> : null}
              <ul className="flex flex-col gap-1">
                {extraItems.map((item) => {
                  const isActive = active(pathname, item.href);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        title={collapsed ? item.label : undefined}
                        aria-current={isActive ? "page" : undefined}
                        className={`flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-base ${
                          collapsed ? "justify-center" : ""
                        } ${
                          isActive
                            ? "bg-[#1D4ED8] font-semibold text-white"
                            : "text-[#94A3B8] hover:bg-[#1E293B] hover:text-white"
                        }`}
                      >
                        <Icon name={item.icon} size={20} className="shrink-0" />
                        {collapsed ? null : <span className="truncate">{item.label}</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </nav>
      </div>

      <button
        type="button"
        onClick={() => setCollapsed(!collapsed)}
        className={`mt-6 flex min-h-[44px] items-center gap-3 rounded-lg px-3 text-base text-[#94A3B8] hover:bg-[#1E293B] hover:text-white ${
          collapsed ? "justify-center" : ""
        }`}
      >
        <Icon name={collapsed ? "chevronRight" : "chevronLeft"} size={20} />
        {collapsed ? null : <span>{word("collapse", lang)}</span>}
      </button>
    </aside>
  );
}

/** Keeps the collapse choice on this device. */
export function useCollapsed(): [boolean, (next: boolean) => void] {
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("finance_menu_collapsed") === "1");
    } catch {}
  }, []);
  return [
    collapsed,
    (next: boolean) => {
      setCollapsed(next);
      try {
        localStorage.setItem("finance_menu_collapsed", next ? "1" : "0");
      } catch {}
    },
  ];
}

/** Bottom bar of five. "More" opens a sheet with every other page. */
export function FinanceMobileNav({ isOwner = true, extraItems }: { isOwner?: boolean; extraItems?: ExtraItem[] } = {}) {
  const pathname = usePathname();
  const { lang } = useLang();
  const w = useW();
  const [more, setMore] = useState(false);

  const moreLink = (item: Item) => (
    <Link
      key={item.href}
      href={item.href}
      onClick={() => setMore(false)}
      className="flex min-h-[52px] items-center gap-3 rounded-lg px-3 text-lg text-[#0F172A] hover:bg-[#F1F5F9]"
    >
      <Icon name={item.icon} size={22} className="text-[#475569]" />
      <span>{word(item.key, lang)}</span>
    </Link>
  );

  return (
    <>
      <nav
        aria-label={word("main_nav", lang)}
        className="fixed inset-x-0 bottom-0 z-20 border-t border-[#E2E8F0] bg-white lg:hidden"
      >
        <div className="grid grid-cols-5">
          {PHONE_ITEMS.map((item) => {
            const isActive = active(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`flex min-h-[64px] flex-col items-center justify-center gap-1 px-1 text-[16px] ${
                  isActive ? "text-[#1D4ED8]" : "text-[#64748B]"
                }`}
              >
                <Icon name={item.icon} size={24} />
                <span className="max-w-full truncate font-semibold">
                  {word(item.key, lang)}
                </span>
              </Link>
            );
          })}
          <button
            type="button"
            onClick={() => setMore(true)}
            className="flex min-h-[64px] flex-col items-center justify-center gap-1 px-1 text-[16px] text-[#64748B]"
          >
            <Icon name="grid" size={24} />
            <span className="font-semibold">{w("more")}</span>
          </button>
        </div>
      </nav>

      {more ? (
        <Sheet titleKey="menu" onClose={() => setMore(false)}>
          <div className="flex flex-col gap-1">
            {GROUPS.flatMap((group) => group.items)
              .filter((item) => isOwner || item.key !== "nav_access")
              .map((item) => moreLink(item))}
            {extraItems?.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMore(false)}
                className="flex min-h-[52px] items-center gap-3 rounded-lg px-3 text-lg text-[#0F172A] hover:bg-[#F1F5F9]"
              >
                <Icon name={item.icon} size={22} className="text-[#475569]" />
                <span>{item.label}</span>
              </Link>
            ))}
          </div>
        </Sheet>
      ) : null}
    </>
  );
}
