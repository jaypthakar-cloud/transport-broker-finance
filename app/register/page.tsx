import Link from "next/link";
import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/auth/context";
import { registerAction } from "@/app/auth-actions";
import { googleAuthEnabled } from "@/lib/auth/supabase-server";
import { Button, Field, Input, Notice } from "@/components/ui";

export const metadata = { title: "Create account · Fleet Fuel Intelligence" };

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const context = await getAppContext();
  if (context) redirect("/overview");
  const params = await searchParams;

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-10">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-blue-600">
          Fleet Fuel Intelligence
        </p>
        <h1 className="mt-3 text-2xl font-semibold text-slate-900">Create your fleet account</h1>
        <p className="mt-1 text-sm text-slate-600">
          You become the owner of a new organisation. Already registered?{" "}
          <Link href="/login" className="font-medium text-blue-600 hover:underline">
            Sign in
          </Link>
        </p>

        {params?.error ? (
          <div className="mt-4">
            <Notice tone="red">{params.error}</Notice>
          </div>
        ) : null}

        {googleAuthEnabled() ? (
          <div className="mt-6">
            <a
              href="/auth/google"
              className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-800 hover:bg-slate-50"
            >
              Continue with Google
            </a>
            <p className="mt-4 text-center text-xs text-slate-500">
              A business account is created from your Google name, or use email below.
            </p>
          </div>
        ) : null}

        <form action={registerAction} className="mt-6 space-y-4">
          <Field label="Your name">
            <Input name="fullName" required autoComplete="name" placeholder="Ramesh Patel" />
          </Field>
          <Field label="Company / fleet name">
            <Input name="organizationName" required placeholder="Patel Roadlines" />
          </Field>
          <Field label="Email">
            <Input name="email" type="email" required autoComplete="email" placeholder="owner@company.com" />
          </Field>
          <Field label="Password" hint="At least 8 characters.">
            <Input name="password" type="password" required minLength={8} autoComplete="new-password" />
          </Field>
          <Button type="submit" className="w-full">
            Create account
          </Button>
        </form>

        <p className="mt-5 text-xs leading-relaxed text-slate-500">
          Your organisation&apos;s vehicles, drivers, fuel readings and documents are visible only to
          your team, enforced by database row level security.
        </p>
      </div>
    </div>
  );
}
