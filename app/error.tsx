"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { logAppError } from "@/app/app-error-actions";
import type { Language } from "@/lib/finance/translations";

const TEXT: Record<Language, { title: string; body: string; retry: string; home: string }> = {
  en: {
    title: "Something went wrong",
    body: "The page could not load. Try again. If it keeps failing, go back to the home screen.",
    retry: "Try again",
    home: "Go to home",
  },
  hi: {
    title: "कुछ गड़बड़ हो गई",
    body: "पेज नहीं खुल सका। फिर कोशिश करें। बार-बार ऐसा हो तो होम स्क्रीन पर जाएँ।",
    retry: "फिर कोशिश करें",
    home: "होम पर जाएँ",
  },
  gu: {
    title: "કંઈક ખોટું થયું",
    body: "પેજ ખૂલી શક્યું નહીં. ફરી પ્રયાસ કરો. વારંવાર થાય તો હોમ સ્ક્રીન પર જાઓ.",
    retry: "ફરી પ્રયાસ કરો",
    home: "હોમ પર જાઓ",
  },
};

function savedLanguage(): Language {
  try {
    const local = localStorage.getItem("app_language");
    if (local === "en" || local === "hi" || local === "gu") return local;
  } catch {}
  try {
    const cookie = document.cookie.match(/(?:^|;\s*)app_language=(en|hi|gu)/);
    if (cookie?.[1] === "en" || cookie?.[1] === "hi" || cookie?.[1] === "gu") return cookie[1];
  } catch {}
  return "en";
}

/**
 * Error boundary. It writes one short note for the owner console and shows a
 * plain retry screen in the chosen language. The note is cleaned on the
 * server: no personal data.
 */
export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const pathname = usePathname();
  const [lang, setLang] = useState<Language>("en");

  useEffect(() => {
    setLang(savedLanguage());
  }, []);

  useEffect(() => {
    void logAppError(pathname || "/", error.message || "Unknown error");
  }, [pathname, error]);

  const home = pathname?.startsWith("/admin") ? "/admin" : "/finance";
  const t = TEXT[lang];

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F4F6FA] px-4 py-10 text-[#0F172A]">
      <div className="w-full max-w-md rounded-2xl border border-[#CBD5E1] bg-white px-5 py-6">
        <h1 className="text-xl font-bold">{t.title}</h1>
        <p className="mt-2 text-base text-[#475569]">{t.body}</p>
        <button
          type="button"
          onClick={reset}
          className="mt-5 min-h-14 w-full rounded-xl bg-[#1D4ED8] px-4 text-lg font-bold text-white active:bg-[#1E3A8A]"
        >
          {t.retry}
        </button>
        <Link
          href={home}
          className="mt-3 flex min-h-14 w-full items-center justify-center rounded-xl border-2 border-[#CBD5E1] px-4 text-lg font-semibold text-[#0F172A]"
        >
          {t.home}
        </Link>
      </div>
    </div>
  );
}
