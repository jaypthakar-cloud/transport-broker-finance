import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { logoutAction } from "@/app/auth-actions";
import { Button } from "@/components/ui";
import { FinanceDesktopNav, FinanceMobileNav } from "@/components/finance-nav";

export const metadata = { title: "Truck Broker Money" };

/**
 * Shell for the broker finance product.
 *
 * Phones get a fixed bottom bar with five large targets. Desktops get a narrow
 * left rail. Text starts at 17px and everything remains usable with one hand.
 */
export default async function FinanceLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();

  return (
    <div className="min-h-screen bg-slate-100 lg:flex">
      <aside className="hidden w-64 shrink-0 flex-col justify-between bg-slate-900 px-4 py-6 lg:sticky lg:top-0 lg:flex lg:h-screen">
        <div>
          <Link href="/finance" className="block px-3">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.16em] text-blue-300">
              Truck Broker
            </span>
            <span className="block text-lg font-bold text-white">Money</span>
          </Link>
          <div className="mt-6">
            <FinanceDesktopNav />
          </div>
        </div>
        <div className="rounded-xl bg-slate-800/80 p-3">
          <p className="truncate text-sm font-semibold text-white">{ctx.orgName}</p>
          <p className="mt-0.5 truncate text-xs text-slate-400">{ctx.email}</p>
          <form action={logoutAction} className="mt-3">
            <Button
              variant="ghost"
              type="submit"
              className="w-full justify-center !border-slate-700 !px-2 !py-2 text-sm !text-slate-200 hover:!bg-slate-700"
            >
              Sign out
            </Button>
          </form>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 lg:hidden">
          <Link href="/finance" className="min-w-0">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.16em] text-blue-700">
              Truck Broker Money
            </span>
            <span className="block truncate text-base font-semibold text-slate-900">{ctx.orgName}</span>
          </Link>
          <form action={logoutAction}>
            <Button variant="secondary" type="submit" className="min-h-11 px-4 text-sm">
              Sign out
            </Button>
          </form>
        </header>

        <main className="mx-auto w-full max-w-4xl px-4 pb-28 pt-5 text-[17px] sm:px-6 lg:pb-12 lg:pt-8">
          {children}
        </main>
      </div>

      <FinanceMobileNav />
    </div>
  );
}
