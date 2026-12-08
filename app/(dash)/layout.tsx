import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { alertCounts } from "@/lib/services/alerts";
import { DesktopNav, MobileNav } from "@/components/nav";
import { logoutAction } from "@/app/auth-actions";
import { Badge, Button } from "@/components/ui";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();
  const counts = await alertCounts(ctx);

  return (
    <div className="min-h-screen lg:flex">
      <aside className="hidden w-60 shrink-0 flex-col justify-between bg-slate-900 px-4 py-6 lg:flex">
        <div>
          <Link href="/overview" className="block px-2">
            <span className="block text-[11px] font-semibold uppercase tracking-[0.18em] text-blue-400">
              Fleet Fuel
            </span>
            <span className="block text-sm font-semibold text-white">Intelligence</span>
          </Link>
          <div className="mt-6">
            <DesktopNav alertCount={counts.unresolved} />
          </div>
        </div>
        <div className="mt-8 rounded-lg bg-slate-800/70 p-3">
          <p className="truncate text-xs font-medium text-white">{ctx.orgName}</p>
          <p className="mt-0.5 truncate text-[11px] text-slate-400">{ctx.email}</p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <Badge tone={ctx.canWrite ? "blue" : "gray"}>{ctx.role}</Badge>
            <form action={logoutAction}>
              <Button variant="ghost" type="submit" className="!px-2 !py-1 text-xs !text-slate-300 hover:!bg-slate-700">
                Sign out
              </Button>
            </form>
          </div>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur lg:hidden">
          <div className="flex items-center justify-between gap-3">
            <Link href="/overview" className="text-sm font-semibold text-slate-900">
              Fleet Fuel Intelligence
            </Link>
            <form action={logoutAction}>
              <Button variant="ghost" type="submit" className="!px-2 !py-1 text-xs">
                Sign out
              </Button>
            </form>
          </div>
          <div className="mt-2">
            <MobileNav />
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
    </div>
  );
}
