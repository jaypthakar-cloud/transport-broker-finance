import Link from "next/link";
import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/auth/context";
import { loginAction } from "@/app/auth-actions";
import { Button, Field, Input, Notice } from "@/components/ui";

export const metadata = { title: "Sign in · Fleet Fuel Intelligence" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const context = await getAppContext();
  if (context) redirect("/overview");
  const params = await searchParams;

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <aside className="flex flex-col justify-between bg-slate-900 px-8 py-10 text-slate-100 lg:w-1/2 lg:px-14">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-blue-400">
            Fleet Fuel Intelligence
          </p>
          <h1 className="mt-6 max-w-md text-3xl font-semibold leading-tight">
            Know how much diesel your trucks really use — for every kilometre.
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-slate-300">
            Diesel is compared against distance travelled, tank levels and refuelling receipts. When
            a truck burns more than the distance justifies, you see it before the money is gone.
          </p>
          <ul className="mt-8 space-y-3 text-sm text-slate-300">
            <li>· Distance measured from GPS or odometer, never guessed.</li>
            <li>· Expected litres vs actual litres, per day, week and month.</li>
            <li>· Works with any GPS vendor, any sensor — or no hardware at all.</li>
            <li>· Every reading is labelled simulated, manual or sensor-verified.</li>
          </ul>
        </div>
        <p className="mt-10 text-xs text-slate-500">
          Built for truck brokers and fleet owners in Gujarat, India.
        </p>
      </aside>

      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <h2 className="text-xl font-semibold text-slate-900">Sign in to your fleet</h2>
          <p className="mt-1 text-sm text-slate-600">
            New here?{" "}
            <Link href="/register" className="font-medium text-blue-600 hover:underline">
              Create an account
            </Link>
          </p>

          {params?.error ? (
            <div className="mt-4">
              <Notice tone="red">{params.error}</Notice>
            </div>
          ) : null}

          <form action={loginAction} className="mt-6 space-y-4">
            <Field label="Email">
              <Input name="email" type="email" autoComplete="email" required placeholder="owner@company.com" />
            </Field>
            <Field label="Password">
              <Input name="password" type="password" autoComplete="current-password" required />
            </Field>
            <Button type="submit" className="w-full">
              Sign in
            </Button>
          </form>

          <p className="mt-6 text-xs leading-relaxed text-slate-500">
            Accounts are isolated at the database level: no organisation can read another
            organisation&apos;s vehicles, drivers or financial records.
          </p>
        </div>
      </main>
    </div>
  );
}
