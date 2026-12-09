import Link from "next/link";
import { redirect } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { getBroker } from "@/lib/finance/brokers";
import { getOrganization } from "@/lib/services/organization";
import { UserFacingError } from "@/lib/services/errors";
import { saveBusinessAction } from "../actions";
import { Notice } from "@/components/ui";

export const metadata = { title: "Set up your business" };

export default async function StartPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const ctx = await requireContext();
  const params = await searchParams;
  const organization = await getOrganization(ctx);

  let alreadySetUp = false;
  try {
    await getBroker(ctx);
    alreadySetUp = true;
  } catch (error) {
    if (!(error instanceof UserFacingError)) throw error;
  }
  if (alreadySetUp) redirect("/finance");

  return (
    <div className="mx-auto max-w-xl">
      <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Set up your business</h1>
      <p className="mt-2 text-slate-600">
        Three details. You can change them later.
      </p>

      {params?.error ? (
        <div className="mt-4">
          <Notice tone="red">{params.error}</Notice>
        </div>
      ) : null}

      {!ctx.canWrite ? (
        <div className="mt-6">
          <Notice tone="amber">
            Your role is read-only. Ask the business owner to finish this setup.
          </Notice>
          <Link href="/finance" className="mt-4 inline-block text-blue-700 underline">
            Back to home
          </Link>
        </div>
      ) : (
        <form action={saveBusinessAction} className="mt-6 space-y-5">
          <label className="block">
            <span className="mb-1.5 block text-base font-semibold text-slate-800">
              Business name
            </span>
            <input
              name="businessName"
              required
              defaultValue={organization.name}
              autoComplete="organization"
              placeholder="Patel Transport"
              className="min-h-14 w-full rounded-xl border-2 border-slate-300 bg-white px-4 text-lg text-slate-900 outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
            />
            <span className="mt-1 block text-sm text-slate-500">The name your customers know.</span>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-base font-semibold text-slate-800">Owner&apos;s name</span>
            <input
              name="ownerName"
              required
              autoComplete="name"
              placeholder="Ramesh Patel"
              className="min-h-14 w-full rounded-xl border-2 border-slate-300 bg-white px-4 text-lg text-slate-900 outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-base font-semibold text-slate-800">Phone number</span>
            <input
              name="phone"
              required
              type="tel"
              inputMode="numeric"
              autoComplete="tel"
              placeholder="98765 43210"
              className="min-h-14 w-full rounded-xl border-2 border-slate-300 bg-white px-4 text-lg text-slate-900 outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
            />
            <span className="mt-1 block text-sm text-slate-500">10 digit mobile number.</span>
          </label>

          <button
            type="submit"
            className="min-h-14 w-full rounded-xl bg-blue-700 px-5 text-lg font-semibold text-white shadow-sm hover:bg-blue-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-200"
          >
            Save and start
          </button>
        </form>
      )}
    </div>
  );
}
