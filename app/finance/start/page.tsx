import Link from "next/link";
import { Icon } from "@/components/icon";
import { cookies } from "next/headers";
import { requireContext } from "@/lib/auth/context";
import { getBroker } from "@/lib/finance/brokers";
import { getOrganization } from "@/lib/services/organization";
import { UserFacingError } from "@/lib/services/errors";
import { saveBusinessAction } from "../actions";
import { Notice } from "@/components/ui";
import { FlashNotice } from "@/app/finance/flash-notice";
import { createTranslator, getLanguageFromCookie } from "@/lib/finance/translations";
import { localizedMetadata } from "@/lib/finance/metadata";

export function generateMetadata() {
  return localizedMetadata("My profile", "मेरी प्रोफ़ाइल", "મારી પ્રોફાઇલ");
}

export default async function StartPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const cookieStore = await cookies();
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  const { t } = createTranslator(lang);

  const ctx = await requireContext();
  const params = await searchParams;
  const organization = await getOrganization(ctx);

  let broker: Awaited<ReturnType<typeof getBroker>> | null = null;
  try {
    broker = await getBroker(ctx);
  } catch (error) {
    if (!(error instanceof UserFacingError)) throw error;
  }

  const backToHomeLabel = lang === "hi" ? "होम में वापस" : lang === "gu" ? "હોમ પર પાછા જાઓ" : "Back to home";

  // A saved business profile: show the real account details, not fixed text.
  // An auto-created profile row has a blank phone until this screen saves it,
  // so the form stays available in that case.
  if (broker && broker.phone.trim() !== "") {
    const title = lang === "hi" ? "मेरी प्रोफ़ाइल" : lang === "gu" ? "મારી પ્રોફાઇલ" : "My profile";
    const subtitle = lang === "hi" ? "आपके खाते का नाम, व्यवसाय का नाम और फोन नंबर।" : lang === "gu" ? "તમારા ખાતાનું નામ, વ્યવસાયનું નામ અને ફોન નંબર." : "Your account name, business name and phone number.";
    const detailsTitle = lang === "hi" ? "व्यक्तिगत और व्यापार विवरण" : lang === "gu" ? "વ્યક્તિગત અને વ્યવસાય વિગતો" : "Personal & Business Details";
    const nameLabel = lang === "hi" ? "पूरा नाम" : lang === "gu" ? "પૂરું નામ" : "Full name";
    const businessLabel = lang === "hi" ? "व्यापार का नाम" : lang === "gu" ? "વ્યવસાયનું નામ" : "Business name";
    const phoneLabel = lang === "hi" ? "पंजीकृत मोबाइल नंबर" : lang === "gu" ? "નોંધાયેલ મોબાઇલ નંબર" : "Registered mobile number";
    const emailLabel = lang === "hi" ? "ईमेल" : lang === "gu" ? "ઈમેલ" : "Email";
    const verifiedLabel = lang === "hi" ? "सत्यापित" : lang === "gu" ? "ચકાસાયેલ" : "Verified";
    const businessName = broker.businessName || organization.name;

    return (
      <div className="flex flex-col gap-4">
        <section className="flex flex-col gap-1">
          <h1 className="text-xl font-bold text-slate-900">{title}</h1>
          <p className="text-sm text-slate-500">{subtitle}</p>
        </section>

        <div className="rounded-xl border border-[#CBD5E1] bg-white p-4">
          <div className="mb-3 flex items-center gap-2">
            <Icon name="business" size={22} className="text-blue-600" />
            <h2 className="text-base font-bold text-slate-900">{detailsTitle}</h2>
          </div>

          <div className="flex flex-col gap-3 border-t border-[#CBD5E1] pt-3">
            <div className="flex flex-col gap-0.5">
              <span className="text-sm text-slate-500">{nameLabel}</span>
              <span className="text-base font-semibold text-slate-900">{broker.ownerName}</span>
            </div>
            <div className="flex flex-col gap-0.5 border-t border-[#CBD5E1] pt-3">
              <span className="text-sm text-slate-500">{businessLabel}</span>
              <span className="text-base font-semibold text-slate-900">{businessName}</span>
            </div>
            <div className="flex flex-col gap-0.5 border-t border-[#CBD5E1] pt-3">
              <span className="text-sm text-slate-500">{emailLabel}</span>
              <span className="text-base font-semibold text-slate-900 break-words">{broker.email || ctx.email}</span>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-[#CBD5E1] pt-3">
              <div className="flex flex-col gap-0.5">
                <span className="text-sm text-slate-500">{phoneLabel}</span>
                <span className="text-base font-semibold tabular-nums text-slate-900">{broker.phone}</span>
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EFF6FF] px-2.5 py-1 text-sm font-semibold text-[#1E40AF]">
                <Icon name="shield" size={18} />
                {verifiedLabel}
              </span>
            </div>
          </div>
        </div>

        <div>
          <Link
            href="/finance"
            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-[#CBD5E1] bg-white px-5 text-sm font-bold text-slate-700 hover:bg-slate-50"
          >
            {backToHomeLabel}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl">
      <FlashNotice ok={params?.ok} error={params?.error} />
      <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">{t("Set up your business")}</h1>
      <p className="mt-2 text-slate-600">{t("setup sub")}</p>


      {!ctx.canWrite ? (
        <div className="mt-6">
          <Notice tone="amber">{t("readonly msg")}</Notice>
          <Link href="/finance" className="mt-4 inline-block text-blue-700 underline">
            {t("back_to_home")}
          </Link>
        </div>
      ) : (
        <form action={saveBusinessAction} className="mt-6 space-y-5">
          <label className="block">
            <span className="mb-1.5 block text-base font-semibold text-slate-800">
              {t("Business name")}
            </span>
            <input
              name="businessName"
              required
              defaultValue={organization.name}
              autoComplete="organization"
              placeholder="Patel Transport"
              className="min-h-14 w-full rounded-xl border-2 border-slate-300 bg-white px-4 text-lg text-slate-900 outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
            />
            <span className="mt-1 block text-sm text-slate-500">{t("business sub")}</span>
          </label>

          <label className="block">
            <span className="mb-1.5 block text-base font-semibold text-slate-800">
              {t("Owner's name")}
            </span>
            <input
              name="ownerName"
              required
              autoComplete="name"
              placeholder="Ramesh Patel"
              className="min-h-14 w-full rounded-xl border-2 border-slate-300 bg-white px-4 text-lg text-slate-900 outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
            />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-base font-semibold text-slate-800">
              {t("Phone number")}
            </span>
            <input
              name="phone"
              required
              type="tel"
              inputMode="numeric"
              autoComplete="tel"
              placeholder="98765 43210"
              className="min-h-14 w-full rounded-xl border-2 border-slate-300 bg-white px-4 text-lg text-slate-900 outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100"
            />
            <span className="mt-1 block text-sm text-slate-500">{t("phone sub")}</span>
          </label>

          <button
            type="submit"
            className="min-h-14 w-full rounded-xl bg-blue-700 px-5 text-lg font-semibold text-white shadow-sm hover:bg-blue-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-200"
          >
            {t("Save and start")}
          </button>
        </form>
      )}
    </div>
  );
}
