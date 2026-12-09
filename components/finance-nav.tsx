"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FINANCE_NAV } from "@/lib/finance/ui";

function isActive(pathname: string, href: string): boolean {
  if (href === "/finance") return pathname === "/finance";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function Icon({ href, active }: { href: string; active: boolean }) {
  const stroke = active ? "currentColor" : "currentColor";
  const common = {
    width: 26,
    height: 26,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke,
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  switch (href) {
    case "/finance/shipments":
      return (
        <svg {...common}>
          <path d="M3 7h11v10H3z" />
          <path d="M14 10h4l3 3v4h-7z" />
          <circle cx="7" cy="17" r="2" />
          <circle cx="17" cy="17" r="2" />
        </svg>
      );
    case "/finance/money":
      return (
        <svg {...common}>
          <rect x="2" y="6" width="20" height="12" rx="2" />
          <circle cx="12" cy="12" r="2.5" />
        </svg>
      );
    case "/finance/trucks":
      return (
        <svg {...common}>
          <path d="M3 16V8h10v8z" />
          <path d="M13 11h4l3 3v2h-7z" />
          <circle cx="7" cy="18" r="2" />
          <circle cx="17" cy="18" r="2" />
        </svg>
      );
    case "/finance/owners":
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="3.5" />
          <path d="M4 20c0-3.5 3.5-5.5 8-5.5s8 2 8 5.5" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path d="M3 11l9-8 9 8" />
          <path d="M5 10v10h14V10" />
        </svg>
      );
  }
}

/** Desktop rail. Hidden on phones. */
export function FinanceDesktopNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Main" className="flex flex-col gap-1">
      {FINANCE_NAV.map((item) => {
        const active = isActive(pathname, item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`flex items-center gap-3 rounded-xl px-4 py-3 text-base ${
              active
                ? "bg-blue-700 font-semibold text-white"
                : "text-slate-200 hover:bg-slate-800 hover:text-white"
            }`}
          >
            <Icon href={item.href} active={active} />
            <span>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** Fixed bottom bar on phones. Five large targets. */
export function FinanceMobileNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      <ul className="grid grid-cols-5">
        {FINANCE_NAV.map((item) => {
          const active = isActive(pathname, item.href);
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-[64px] flex-col items-center justify-center gap-1 px-1 py-2 text-[12px] leading-tight ${
                  active ? "font-semibold text-blue-700" : "text-slate-600"
                }`}
              >
                <Icon href={item.href} active={active} />
                <span className="truncate">{item.short}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
