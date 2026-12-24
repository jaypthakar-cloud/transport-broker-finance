import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/auth/context";
import { loginAction } from "@/app/auth-actions";
import { googleAuthEnabled } from "@/lib/auth/supabase-server";
import { Notice } from "@/components/ui";
import { LanguageSelector } from "@/components/language-selector";
import { getLanguageFromCookie, type Language } from "@/lib/finance/translations";
import { localizedMetadata } from "@/lib/finance/metadata";

export function generateMetadata() {
  return localizedMetadata("Sign in", "साइन इन", "સાઇન ઇન");
}

/** Phone the owner answers on. Login page and the Help block only. */
const SUPPORT_PHONE = "6358732300";
const SUPPORT_WHATSAPP = "916358732300";

const TEXT: Record<
  Language,
  {
    tagline: string;
    slogan: string;
    line: string;
    signIn: string;
    email: string;
    password: string;
    forgot: string;
    submit: string;
    newHere: string;
    create: string;
    call: string;
    reply: string;
    error: string;
    locked: string;
    google: string;
    resetSaved: string;
  }
> = {
  en: {
    tagline: "For truck brokers and truck owners",
    slogan: "All your truck money in one place.",
    line: "Who owes you. Whom you owe. One screen.",
    signIn: "Sign in",
    email: "Email",
    password: "Password",
    forgot: "Forgot password?",
    submit: "Sign in",
    newHere: "New here?",
    create: "Create an account",
    call: "Call or WhatsApp:",
    reply: "We reply in Hindi, Gujarati or English.",
    error: "Check your email and password.",
    locked: "Too many wrong passwords. Try again after 15 minutes.",
    google: "Continue with Google",
    resetSaved: "Password saved. Sign in with your new password.",
  },
  hi: {
    tagline: "ट्रक ब्रोकर और ट्रक मालिकों के लिए",
    slogan: "आपके ट्रक के सारे पैसे, एक जगह।",
    line: "कौन आपको देगा। किसे आप देंगे। एक स्क्रीन।",
    signIn: "साइन इन करें",
    email: "ईमेल",
    password: "पासवर्ड",
    forgot: "पासवर्ड भूल गए?",
    submit: "साइन इन करें",
    newHere: "नए हैं?",
    create: "खाता बनाएं",
    call: "कॉल या WhatsApp:",
    reply: "हम हिंदी, गुजराती या अंग्रेज़ी में जवाब देते हैं।",
    error: "अपना ईमेल और पासवर्ड देखें।",
    locked: "बहुत बार गलत पासवर्ड। 15 मिनट बाद फिर कोशिश करें।",
    google: "Google से जारी रखें",
    resetSaved: "पासवर्ड सहेजा गया। नए पासवर्ड से साइन इन करें।",
  },
  gu: {
    tagline: "ટ્રક બ્રોકર અને ટ્રક માલિકો માટે",
    slogan: "તમારા ટ્રકના બધા પૈસા, એક જગ્યાએ.",
    line: "કોણ તમને આપશે. તમે કોને આપશો. એક સ્ક્રીન.",
    signIn: "સાઇન ઇન કરો",
    email: "ઈમેલ",
    password: "પાસવર્ડ",
    forgot: "પાસવર્ડ ભૂલી ગયા?",
    submit: "સાઇન ઇન કરો",
    newHere: "નવા છો?",
    create: "ખાતું બનાવો",
    call: "કૉલ અથવા WhatsApp:",
    reply: "અમે હિન્દી, ગુજરાતી અથવા અંગ્રેજીમાં જવાબ આપીએ છીએ.",
    error: "તમારો ઈમેલ અને પાસવર્ડ તપાસો.",
    locked: "ઘણી વાર ખોટો પાસવર્ડ. 15 મિનિટ પછી ફરી પ્રયાસ કરો.",
    google: "Google સાથે ચાલુ રાખો",
    resetSaved: "પાસવર્ડ સાચવ્યો. નવા પાસવર્ડથી સાઇન ઇન કરો.",
  },
};

const input =
  "min-h-14 w-full rounded-xl border-2 border-slate-300 bg-white px-4 text-lg text-slate-900 outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; reset?: string }>;
}) {
  const context = await getAppContext();
  if (context) redirect("/finance");
  const [params, cookieStore] = await Promise.all([searchParams, cookies()]);
  const language = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  const t = TEXT[language];

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <div className="absolute right-4 top-4 z-10">
        <LanguageSelector language={language} />
      </div>

      <aside className="flex flex-col justify-between bg-slate-900 px-5 py-8 text-slate-100 sm:px-8 lg:w-1/2 lg:px-14 lg:py-10">
        <div className="min-w-0">
          <p className="text-2xl font-extrabold tracking-[0.12em] text-white">HISAAB</p>
          <p className="mt-1 text-sm font-semibold text-blue-300">{t.tagline}</p>

          <h1 className="mt-6 max-w-md break-words text-2xl font-semibold leading-snug sm:text-3xl">
            {t.slogan}
          </h1>
          <p className="mt-3 max-w-md text-base leading-relaxed text-slate-300">{t.line}</p>
        </div>

        <div className="mt-10 border-t border-slate-700 pt-4 text-sm text-slate-300">
          <p className="font-semibold text-slate-100">
            {t.call}{" "}
            <a href={`tel:${SUPPORT_PHONE}`} className="font-bold text-blue-300 underline">
              {SUPPORT_PHONE}
            </a>
          </p>
          <p className="mt-1">
            <a
              href={`https://wa.me/${SUPPORT_WHATSAPP}`}
              className="font-semibold text-blue-300 underline"
            >
              WhatsApp
            </a>
          </p>
          <p className="mt-1 text-xs text-slate-400">{t.reply}</p>
        </div>
      </aside>

      <main className="flex flex-1 items-center justify-center px-4 py-8 sm:px-8">
        <div className="w-full max-w-sm">
          <h2 className="text-2xl font-bold text-slate-900">{t.signIn}</h2>
          <p className="mt-1 text-base text-slate-600">
            {t.newHere}{" "}
            <Link href="/register" className="font-semibold text-blue-700 underline">
              {t.create}
            </Link>
          </p>

          {params?.error ? (
            <div className="mt-4">
              <Notice tone="red">{params.error === "locked" ? t.locked : t.error}</Notice>
            </div>
          ) : null}

          {params?.reset === "1" ? (
            <div className="mt-4">
              <Notice tone="green">{t.resetSaved}</Notice>
            </div>
          ) : null}

          {googleAuthEnabled() ? (
            <a
              href="/auth/google"
              className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-slate-300 bg-white px-4 text-base font-semibold text-slate-800 hover:bg-slate-50"
            >
              {t.google}
            </a>
          ) : null}

          <form action={loginAction} className="mt-5 space-y-4">
            <input type="hidden" name="lang" value={language} />
            <label className="block">
              <span className="mb-1 block text-base font-semibold text-slate-800">{t.email}</span>
              <input
                name="email"
                type="email"
                autoComplete="email"
                required
                inputMode="email"
                className={input}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-base font-semibold text-slate-800">{t.password}</span>
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                className={input}
              />
            </label>
            <button
              type="submit"
              className="min-h-14 w-full rounded-xl bg-blue-700 px-5 text-xl font-bold text-white hover:bg-blue-800"
            >
              {t.submit}
            </button>
          </form>

          <Link
            href="/forgot-password"
            className="mt-4 inline-flex min-h-11 items-center text-base font-semibold text-blue-700 underline"
          >
            {t.forgot}
          </Link>
        </div>
      </main>
    </div>
  );
}
