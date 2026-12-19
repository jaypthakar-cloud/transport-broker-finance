"use client";

import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { Language } from "@/lib/finance/translations";

/**
 * Language lives on the client so one tap repaints the whole page.
 * The cookie and localStorage keep the choice for the next visit and for the
 * server render, but no request happens when the user taps.
 */
interface LangValue {
  lang: Language;
  setLang: (next: Language) => void;
}

const LangContext = createContext<LangValue>({ lang: "en", setLang: () => {} });

export function LangProvider({
  initialLang,
  children,
}: {
  initialLang: Language;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [lang, setLangState] = useState<Language>(initialLang);

  // The server already rendered initialLang from the cookie. If localStorage
  // holds a different value, adopt it once, without a reload.
  useEffect(() => {
    try {
      const saved = localStorage.getItem("app_language");
      if ((saved === "en" || saved === "hi" || saved === "gu") && saved !== initialLang) {
        setLangState(saved);
        document.cookie = `app_language=${saved}; path=/; max-age=${60 * 60 * 24 * 365}`;
        router.refresh();
      }
    } catch {}
  }, [initialLang, router]);

  const setLang = useCallback(
    (next: Language) => {
      setLangState(next);
      try {
        localStorage.setItem("app_language", next);
        document.cookie = `app_language=${next}; path=/; max-age=${60 * 60 * 24 * 365}`;
      } catch {}
      // Server-rendered forms read the cookie. Refresh so they use the new language.
      router.refresh();
    },
    [router],
  );

  const value = useMemo(() => ({ lang, setLang }), [lang, setLang]);

  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang() {
  return useContext(LangContext);
}
