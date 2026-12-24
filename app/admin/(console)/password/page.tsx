import Link from "next/link";
import { requireAdmin } from "@/lib/admin/auth";
import { changeAdminPasswordAction } from "../actions";

export const metadata = { title: "Change password · Owner console" };

const INPUT =
  "min-h-14 w-full rounded-xl border-2 border-stone-300 bg-white px-4 text-lg text-stone-900 outline-none focus:border-green-800 focus:ring-4 focus:ring-green-100";

export default async function AdminPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  await requireAdmin();
  const { saved, error } = await searchParams;

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <Link href="/admin" className="text-lg font-semibold text-[#14532D] underline">
        Back to the console
      </Link>

      <header>
        <h1 className="text-3xl font-bold leading-tight">Change your password</h1>
        <p className="mt-2 text-lg text-stone-700">
          This is the password for the owner console only. Broker passwords do not change.
        </p>
      </header>

      {saved ? (
        <p className="rounded-xl border-2 border-green-300 bg-green-50 px-4 py-3 text-lg text-green-900">
          New password saved. Use it the next time you sign in.
        </p>
      ) : null}
      {error ? (
        <p className="rounded-xl border-2 border-red-300 bg-red-50 px-4 py-3 text-lg text-red-900">
          {error}
        </p>
      ) : null}

      <form
        action={changeAdminPasswordAction}
        className="flex flex-col gap-5 rounded-2xl border-2 border-stone-200 bg-white p-5"
      >
        <label className="block">
          <span className="mb-1 block text-lg font-semibold text-stone-800">Old password</span>
          <input
            className={INPUT}
            type="password"
            name="current"
            autoComplete="current-password"
            required
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-lg font-semibold text-stone-800">New password</span>
          <input
            className={INPUT}
            type="password"
            name="next"
            autoComplete="new-password"
            minLength={10}
            required
          />
          <span className="mt-1 block text-base text-stone-600">At least 10 characters.</span>
        </label>

        <button
          type="submit"
          className="min-h-14 w-full rounded-xl bg-[#14532D] px-4 text-lg font-bold text-white active:bg-[#0B3B1F]"
        >
          Save new password
        </button>
      </form>
    </div>
  );
}
