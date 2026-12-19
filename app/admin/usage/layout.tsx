import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { isUsageAdmin } from "@/lib/services/usage";
import { FinanceMobileNav, FinanceSidebar } from "@/components/finance-nav";
import { LangProvider } from "@/components/lang-provider";
import { getLanguageFromCookie } from "@/lib/finance/translations";
import { logoutAction } from "@/app/auth-actions";
import { Button } from "@/components/ui";

/** The real broker menu, with this private page added as the current item. */
const ADMIN_ITEMS = [{ href: "/admin/usage", label: "Company usage", icon: "chart" }];

export default async function AdminUsageLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireContext();

  // Server-side allow-list check. Anyone not on the list is sent away before
  // any admin data is fetched.
  if (!isUsageAdmin(ctx.email)) {
    redirect("/login");
  }

  const cookieStore = await cookies();
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);

  return (
    <LangProvider initialLang={lang}>
      <div className="finance-canvas min-h-screen lg:flex lg:h-screen lg:overflow-hidden">
        <FinanceSidebar orgName={ctx.orgName} extraItems={ADMIN_ITEMS} />

        <div className="flex min-w-0 flex-1 flex-col lg:h-screen lg:min-h-0">
          <header className="sticky top-0 z-20 border-b border-[#E2E8F0] bg-white px-4 py-3 lg:hidden">
            <div className="flex items-center justify-between gap-3">
              <Link href="/finance" className="text-base font-bold text-[#0F172A]">
                HISAAB
              </Link>
              <form action={logoutAction}>
                <Button variant="ghost" type="submit" className="!px-2 !py-1 text-xs">
                  Sign out
                </Button>
              </form>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 pb-28 pt-6 sm:px-6 lg:overflow-y-auto lg:pb-10 lg:pt-7">
            {children}
          </main>
        </div>

        <FinanceMobileNav extraItems={ADMIN_ITEMS} />
      </div>
    </LangProvider>
  );
}
