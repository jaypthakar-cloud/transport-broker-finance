import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { signOutAdminAction } from "@/app/admin/login/actions";

export const metadata = { title: "Owner console" };

/**
 * The owner console has its own top bar and nothing else. There is no broker
 * sidebar, no broker bottom menu and no language switch. Every page under this
 * layout needs the hisaab_admin cookie; a broker session does not pass.
 */
export default async function OwnerConsoleLayout({ children }: { children: React.ReactNode }) {
  await requireAdmin();

  return (
    <div className="flex min-h-screen flex-col bg-[#FAF7F2] text-stone-900">
      <header className="sticky top-0 z-20 bg-[#14532D] text-white">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link href="/admin" className="text-xl font-bold">
            Owner console
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/admin/password"
              className="flex min-h-12 items-center rounded-full px-4 text-base font-semibold text-green-100 underline"
            >
              Password
            </Link>
            <form action={signOutAdminAction}>
              <button
                type="submit"
                className="min-h-12 rounded-full border-2 border-green-200 px-5 text-base font-semibold text-white active:bg-[#0B3B1F]"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 pb-16 pt-6">{children}</main>
    </div>
  );
}
