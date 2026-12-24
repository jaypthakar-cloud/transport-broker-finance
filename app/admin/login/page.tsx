import Link from "next/link";
import { redirect } from "next/navigation";
import { adminPasswordExists, readAdminCookie } from "@/lib/admin/auth";
import { setupAdminAction, signInAdminAction } from "./actions";

export const metadata = { title: "Owner console sign in" };

const INPUT =
  "min-h-14 w-full rounded-xl border-2 border-stone-300 bg-white px-4 text-lg text-stone-900 outline-none focus:border-green-800 focus:ring-4 focus:ring-green-100";

export default async function OwnerLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const admin = await readAdminCookie();
  if (admin) redirect("/admin");

  const { error } = await searchParams;
  const setup = !(await adminPasswordExists());

  return (
    <div className="flex min-h-screen flex-col bg-[#FAF7F2] text-stone-900">
      <header className="bg-[#14532D] px-4 py-4 text-white">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-3">
          <span className="text-xl font-bold">Owner console</span>
          <Link href="/" className="text-base font-semibold text-green-100 underline">
            Back to site
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-xl flex-1 px-4 py-8">
        <h1 className="text-3xl font-bold leading-tight">
          {setup ? "Create your admin password" : "Sign in"}
        </h1>
        <p className="mt-3 text-lg text-stone-700">
          {setup
            ? "First time here. Make a password for the owner console."
            : "Sign in to see how the brokers are doing."}
        </p>

        {error ? (
          <div className="mt-5 rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 text-lg text-red-900">
            {error}
          </div>
        ) : null}

        <form
          action={setup ? setupAdminAction : signInAdminAction}
          className="mt-6 flex flex-col gap-5 rounded-2xl border-2 border-stone-200 bg-white p-5"
        >
          <label className="block">
            <span className="mb-1 block text-lg font-semibold text-stone-800">Email</span>
            <input
              className={INPUT}
              type="email"
              name="email"
              autoComplete="email"
              required
              inputMode="email"
            />
          </label>

          <label className="block">
            <span className="mb-1 block text-lg font-semibold text-stone-800">
              {setup ? "New password" : "Password"}
            </span>
            <input
              className={INPUT}
              type="password"
              name="password"
              autoComplete={setup ? "new-password" : "current-password"}
              minLength={setup ? 10 : undefined}
              required
            />
            {setup ? <span className="mt-1 block text-base text-stone-600">At least 10 characters.</span> : null}
          </label>

          {setup ? (
            <label className="block">
              <span className="mb-1 block text-lg font-semibold text-stone-800">
                Type the new password again
              </span>
              <input
                className={INPUT}
                type="password"
                name="repeat"
                autoComplete="new-password"
                minLength={10}
                required
              />
            </label>
          ) : null}

          <button
            type="submit"
            className="min-h-14 w-full rounded-xl bg-[#14532D] px-4 text-lg font-bold text-white active:bg-[#0B3B1F]"
          >
            {setup ? "Create password" : "Sign in"}
          </button>
        </form>

        <p className="mt-6 text-base text-stone-600">
          This page is for the website owner only. Broker accounts cannot use it.
        </p>
      </main>
    </div>
  );
}
