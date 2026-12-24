import { cookies } from "next/headers";
import { requireContext } from "@/lib/auth/context";
import { touchTodayUsage } from "@/lib/services/usage";
import { FinanceHeader } from "@/components/finance-header";
import { FinanceMobileNav, FinanceSidebar } from "@/components/finance-nav";
import { LangProvider } from "@/components/lang-provider";
import { getLanguageFromCookie } from "@/lib/finance/translations";

export const metadata = { title: "HISAAB" };

/**
 * Shell for the finance product.
 *
 * Desktop: a fixed rail on the left that never moves, a white top bar and one
 * scrolling column. Phone: a small header, a bottom bar of five, and enough
 * space at the bottom so nothing hides behind the bar.
 *
 * The language comes from the cookie, so the first paint is already in the
 * chosen language. A tap then repaints on the client alone.
 */
export default async function FinanceLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();

  // One cheap write per request: update today's usage row and the company
  // last_seen_at. No page names, no IP, no device details, no per-click logging.
  await touchTodayUsage(ctx);

  const cookieStore = await cookies();
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);

  return (
    <LangProvider initialLang={lang}>
      <div className="finance-canvas min-h-screen lg:flex lg:h-screen lg:overflow-hidden">
        <FinanceSidebar orgName={ctx.orgName} isOwner={ctx.role === "owner"} />

        <div className="flex min-w-0 flex-1 flex-col lg:h-screen lg:min-h-0">
          <FinanceHeader
            orgName={ctx.orgName}
            personName={ctx.personName ?? ctx.orgName}
            role={ctx.role}
          />

          <main className="mx-auto w-full max-w-[1180px] flex-1 px-4 pb-28 pt-6 sm:px-6 lg:overflow-y-auto lg:pb-10 lg:pt-7">
            {children}
          </main>
        </div>

        <FinanceMobileNav isOwner={ctx.role === "owner"} />
      </div>
    </LangProvider>
  );
}
