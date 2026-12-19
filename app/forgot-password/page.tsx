import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/auth/context";
import { Notice } from "@/components/ui";
import { LanguageSelector } from "@/components/language-selector";
import { getLanguageFromCookie, type Language } from "@/lib/finance/translations";
import { localizedMetadata } from "@/lib/finance/metadata";
import { requestResetAction, resetPasswordAction } from "./actions";

export function generateMetadata() {
  return localizedMetadata("Forgot password", "पासवर्ड भूल गए", "પાસવર્ડ ભૂલી ગયા");
}

const PHONE = "6358732300";
const WHATSAPP = "916358732300";

const TEXT: Record<
  Language,
  {
    title: string;
    sub: string;
    email: string;
    send: string;
    code: string;
    password: string;
    save: string;
    back: string;
    mailed: string;
    callTitle: string;
    call: string;
    reply: string;
    badEmail: string;
    badCode: string;
    expired: string;
    tooMany: string;
    shortPassword: string;
  }
> = {
  en: {
    title: "Forgot password",
    sub: "We will send a six-digit code to your email.",
    email: "Email",
    send: "Send code",
    code: "Six-digit code",
    password: "New password",
    save: "Save new password",
    back: "Back to sign in",
    mailed: "If this email has an account, a code is on its way. It works for 15 minutes.",
    callTitle: "Reset by phone",
    call: "Call or WhatsApp us on 6358732300 to reset your password",
    reply: "We reply in Hindi, Gujarati or English.",
    badEmail: "Enter a valid email address.",
    badCode: "The code is wrong, or the new password is under 8 characters.",
    expired: "This code has expired. Ask for a new one.",
    tooMany: "Too many wrong codes. Ask for a new one.",
    shortPassword: "The new password must have at least 8 characters.",
  },
  hi: {
    title: "पासवर्ड भूल गए",
    sub: "हम आपके ईमेल पर छह अंकों का कोड भेजेंगे।",
    email: "ईमेल",
    send: "कोड भेजें",
    code: "छह अंकों का कोड",
    password: "नया पासवर्ड",
    save: "नया पासवर्ड सहेजें",
    back: "साइन इन पर वापस",
    mailed: "अगर इस ईमेल का खाता है, तो कोड भेज दिया गया है। यह 15 मिनट तक चलेगा।",
    callTitle: "फोन से रीसेट करें",
    call: "पासवर्ड रीसेट करने के लिए 6358732300 पर कॉल या WhatsApp करें",
    reply: "हम हिंदी, गुजराती या अंग्रेज़ी में जवाब देते हैं।",
    badEmail: "सही ईमेल पता डालें।",
    badCode: "कोड गलत है, या नया पासवर्ड 8 अक्षर से छोटा है।",
    expired: "यह कोड खत्म हो गया। नया कोड मांगें।",
    tooMany: "बहुत बार गलत कोड। नया कोड मांगें।",
    shortPassword: "नया पासवर्ड कम से कम 8 अक्षर का होना चाहिए।",
  },
  gu: {
    title: "પાસવર્ડ ભૂલી ગયા",
    sub: "અમે તમારા ઈમેલ પર છ અંકનો કોડ મોકલીશું.",
    email: "ઈમેલ",
    send: "કોડ મોકલો",
    code: "છ અંકનો કોડ",
    password: "નવો પાસવર્ડ",
    save: "નવો પાસવર્ડ સાચવો",
    back: "સાઇન ઇન પર પાછા",
    mailed: "જો આ ઈમેલનું ખાતું હોય, તો કોડ મોકલાઈ ગયો છે. તે 15 મિનિટ ચાલશે.",
    callTitle: "ફોનથી રીસેટ કરો",
    call: "પાસવર્ડ રીસેટ કરવા 6358732300 પર કૉલ અથવા WhatsApp કરો",
    reply: "અમે હિન્દી, ગુજરાતી અથવા અંગ્રેજીમાં જવાબ આપીએ છીએ.",
    badEmail: "સાચું ઈમેલ સરનામું દાખલ કરો.",
    badCode: "કોડ ખોટો છે, અથવા નવો પાસવર્ડ 8 અક્ષરથી ટૂંકો છે.",
    expired: "આ કોડ પૂરો થઈ ગયો. નવો કોડ માંગો.",
    tooMany: "ઘણી વાર ખોટો કોડ. નવો કોડ માંગો.",
    shortPassword: "નવો પાસવર્ડ ઓછામાં ઓછા 8 અક્ષરનો હોવો જોઈએ.",
  },
};

const input =
  "min-h-14 w-full rounded-xl border-2 border-slate-300 bg-white px-4 text-lg text-slate-900 outline-none focus:border-blue-600 focus:ring-4 focus:ring-blue-100";

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ step?: string; email?: string; mailed?: string; error?: string }>;
}) {
  const context = await getAppContext();
  if (context) redirect("/finance");

  const params = await searchParams;
  const cookieStore = await cookies();
  const language = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  const t = TEXT[language];
  const step = params.step === "code" ? "code" : "email";
  const email = params.email ?? "";

  const error =
    params.error === "expired"
      ? t.expired
      : params.error === "too-many"
        ? t.tooMany
        : params.error === "bad"
          ? t.badCode
          : params.error === "email"
            ? t.badEmail
            : null;

  return (
    <div className="flex min-h-screen flex-col bg-slate-100">
      <div className="flex items-center justify-between px-4 py-4 sm:px-8">
        <Link href="/login" className="text-2xl font-extrabold tracking-[0.12em] text-blue-800">
          HISAAB
        </Link>
        <LanguageSelector language={language} />
      </div>

      <main className="flex flex-1 items-start justify-center px-4 pb-10">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900">{t.title}</h1>
          <p className="mt-1 text-base text-slate-700">{t.sub}</p>

          {error ? (
            <div className="mt-4">
              <Notice tone="red">{error}</Notice>
            </div>
          ) : null}

          {step === "code" && params.mailed === "1" ? (
            <div className="mt-4">
              <Notice tone="green">{t.mailed}</Notice>
            </div>
          ) : null}

          {step === "email" ? (
            <form action={requestResetAction} className="mt-5 space-y-4">
              <label className="block">
                <span className="mb-1 block text-base font-semibold text-slate-800">{t.email}</span>
                <input name="email" type="email" required autoComplete="email" className={input} />
              </label>
              <button
                type="submit"
                className="min-h-14 w-full rounded-xl bg-blue-700 px-5 text-lg font-bold text-white hover:bg-blue-800"
              >
                {t.send}
              </button>
            </form>
          ) : (
            <form action={resetPasswordAction} className="mt-5 space-y-4">
              <input type="hidden" name="email" value={email} />
              <input type="hidden" name="lang" value={language} />
              <p className="text-base font-semibold text-slate-800">{email}</p>
              <label className="block">
                <span className="mb-1 block text-base font-semibold text-slate-800">{t.code}</span>
                <input
                  name="code"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={6}
                  required
                  autoComplete="one-time-code"
                  className={input}
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-base font-semibold text-slate-800">{t.password}</span>
                <input
                  name="password"
                  type="password"
                  required
                  minLength={8}
                  autoComplete="new-password"
                  className={input}
                />
              </label>
              <button
                type="submit"
                className="min-h-14 w-full rounded-xl bg-blue-700 px-5 text-lg font-bold text-white hover:bg-blue-800"
              >
                {t.save}
              </button>
            </form>
          )}

          <div className="mt-6 rounded-xl border-2 border-blue-200 bg-blue-50 px-4 py-3">
            <p className="text-base font-bold text-blue-900">{t.callTitle}</p>
            <p className="mt-1 text-base text-blue-900">{t.call}</p>
            <p className="mt-2 flex flex-wrap gap-3 text-base font-semibold">
              <a href={`tel:${PHONE}`} className="text-blue-800 underline">
                {t.callTitle}
              </a>
              <a href={`https://wa.me/${WHATSAPP}`} className="text-blue-800 underline">
                WhatsApp
              </a>
            </p>
            <p className="mt-1 text-sm text-blue-800">{t.reply}</p>
          </div>

          <Link
            href="/login"
            className="mt-5 inline-flex min-h-11 items-center text-base font-semibold text-blue-700 underline"
          >
            {t.back}
          </Link>
        </div>
      </main>
    </div>
  );
}
