import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { listOrganizationAccess, listSignInAttempts } from "@/lib/services/organization";
import { formatDateTime } from "@/lib/format";
import { createTranslator, getLanguageFromCookie } from "@/lib/finance/translations";
import { localizedMetadata } from "@/lib/finance/metadata";
import { Notice, formInputClass } from "@/components/ui";
import { addStaffAction, removeStaffAction } from "./actions";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Access", "पहुँच", "ઍક્સેસ");
}

export default async function AccessPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const ctx = await requireContext();
  if (ctx.role !== "owner") redirect("/finance");
  const [cookieStore, params, team, attempts] = await Promise.all([
    cookies(),
    searchParams,
    listOrganizationAccess(ctx),
    listSignInAttempts(ctx),
  ]);
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  const { t } = createTranslator(lang);
  const staff = team.filter((member) => member.role === "staff");

  return (
    <div className="space-y-8 text-lg">
      <header>
        <Link href="/finance" className="inline-flex min-h-12 items-center text-lg font-semibold text-blue-800 underline">
          {t("back_to_home")}
        </Link>
        <h1 className="mt-3 text-3xl font-bold text-slate-950 sm:text-4xl">{t("access_title")}</h1>
        <p className="mt-2 text-lg text-slate-700">{t("access_intro")}</p>
      </header>

      {params?.ok === "staff_added" ? <Notice tone="green">{t("staff_added")}</Notice> : null}
      {params?.ok === "staff_removed" ? <Notice tone="green">{t("staff_removed")}</Notice> : null}
      {params?.error ? <Notice tone="red">{params.error}</Notice> : null}

      <section aria-label={t("who_has_access")} className="space-y-4">
        <h2 className="text-2xl font-bold text-slate-950">{t("who_has_access")}</h2>
        <ul className="space-y-3">
          {team.map((member) => (
            <li key={member.userId} className="rounded-2xl border-2 border-slate-300 bg-white p-5">
              <p className="text-xl font-bold text-slate-950">{member.fullName ?? member.email ?? "—"}</p>
              {member.fullName && member.email ? <p className="mt-1 text-lg text-slate-700">{member.email}</p> : null}
              <p className="mt-1 text-lg text-slate-700">
                {member.role === "owner" ? t("role_owner") : member.role === "staff" ? t("role_staff") : t("role_readonly")}
              </p>
              {member.role === "staff" ? (
                <form action={removeStaffAction} className="mt-4">
                  <input type="hidden" name="userId" value={member.userId} />
                  <button type="submit" className="min-h-12 rounded-xl border-2 border-red-700 px-5 text-lg font-semibold text-red-800 hover:bg-red-50">
                    {t("remove_staff")}
                  </button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      </section>

      <section aria-label={t("add_staff")} className="rounded-2xl border-2 border-slate-300 bg-white p-5 sm:p-6">
        <h2 className="text-2xl font-bold text-slate-950">{t("add_staff")}</h2>
        <p className="mt-2 text-lg text-slate-700">{t("staff_password_note")}</p>
        <form action={addStaffAction} className="mt-5 space-y-4">
          <label className="block">
            <span className="mb-1 block text-lg font-semibold text-slate-800">{t("name")}</span>
            <input name="fullName" required autoComplete="name" className={formInputClass} />
          </label>
          <label className="block">
            <span className="mb-1 block text-lg font-semibold text-slate-800">{t("email")}</span>
            <input name="email" type="email" required autoComplete="email" className={formInputClass} />
          </label>
          <label className="block">
            <span className="mb-1 block text-lg font-semibold text-slate-800">{t("temporary_password")}</span>
            <input name="password" type="password" required minLength={8} autoComplete="new-password" className={formInputClass} />
          </label>
          <button type="submit" className="min-h-14 w-full rounded-xl bg-blue-700 px-6 text-xl font-bold text-white hover:bg-blue-800">
            {t("add_staff")}
          </button>
        </form>
      </section>

      <section aria-label={t("recent_sign_ins")}>
        <h2 className="text-2xl font-bold text-slate-950">{t("recent_sign_ins")}</h2>
        <p className="mt-2 text-lg text-slate-700">{t("access_log_scope")}</p>
        {attempts.length === 0 ? (
          <p className="mt-3 rounded-2xl border-2 border-dashed border-slate-300 bg-white p-5 text-lg text-slate-700">
            {t("no_sign_ins")}
          </p>
        ) : (
          <ul className="mt-3 space-y-3">
            {attempts.map((attempt, index) => (
              <li key={`${attempt.email}-${attempt.attemptedAt}-${index}`} className="rounded-2xl border-2 border-slate-300 bg-white p-5">
                <p className="break-all text-lg font-semibold text-slate-950">{attempt.email}</p>
                <p className={`mt-1 text-lg font-bold ${attempt.success ? "text-emerald-800" : "text-red-800"}`}>
                  {attempt.success ? t("sign_in_success") : attempt.result === "locked" ? t("sign_in_locked") : t("sign_in_failed")}
                </p>
                <p className="mt-1 text-lg text-slate-700">{formatDateTime(attempt.attemptedAt, lang)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
