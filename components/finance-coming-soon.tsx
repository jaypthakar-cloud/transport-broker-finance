import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Temporary screen for a section that is not built yet.
 *
 * It is honest: no sample money is shown, and it says what will appear here.
 * Each of these is replaced in the owner, truck, shipment and money phases.
 */
export function FinanceComingSoon({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children?: ReactNode;
}) {
  return (
    <>
      <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">{title}</h1>
      {children ? <div className="mt-3">{children}</div> : null}
      <div className="mt-5 rounded-2xl border-2 border-dashed border-slate-300 bg-white p-6 text-center">
        <p className="text-lg font-semibold text-slate-900">This screen is being built.</p>
        <p className="mx-auto mt-2 max-w-md text-slate-600">{description}</p>
        <Link
          href="/finance"
          className="mt-5 inline-flex min-h-12 items-center rounded-xl border-2 border-slate-300 bg-white px-5 text-base font-semibold text-slate-800"
        >
          Back to home
        </Link>
      </div>
    </>
  );
}
