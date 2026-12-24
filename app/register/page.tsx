import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getAppContext } from "@/lib/auth/context";
import { LanguageSelector } from "@/components/language-selector";
import { getLanguageFromCookie } from "@/lib/finance/translations";
import { word } from "@/lib/finance/words";
import { localizedMetadata } from "@/lib/finance/metadata";
import { RegisterForm } from "./register-form";

export function generateMetadata() {
  return localizedMetadata("Create account", "खाता बनाएं", "ખાતું બનાવો");
}

export default async function RegisterPage() {
  const context = await getAppContext();
  if (context) redirect("/finance");
  const cookieStore = await cookies();
  const language = getLanguageFromCookie(cookieStore.get("app_language")?.value);

  return (
    <div className="flex min-h-[100dvh] w-full items-start justify-center overflow-x-hidden bg-slate-100 px-3 py-4 sm:items-center sm:px-4 sm:py-10">
      <div className="w-full min-w-0 max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-2xl font-extrabold tracking-[0.12em] text-blue-800">HISAAB</p>
          <LanguageSelector language={language} />
        </div>
        <h1 className="mt-3 text-2xl font-bold text-slate-900">{word("register_title", language)}</h1>
        <p className="mt-1 text-base text-slate-700">
          {word("register_subtitle", language)} {word("register_already", language)}{" "}
          <Link href="/login" className="font-semibold text-blue-700 underline">
            {word("register_sign_in", language)}
          </Link>
        </p>

        <RegisterForm language={language} />
      </div>
    </div>
  );
}
