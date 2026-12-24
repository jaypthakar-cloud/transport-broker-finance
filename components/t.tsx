"use client";

import { en, gu, hi } from "@/lib/finance/translations";
import { useLang } from "./lang-provider";

const DICTS = { en, hi, gu };

/** One dictionary word, switched on the client with no reload. */
export function T({ k }: { k: string }) {
  const { lang } = useLang();
  const dict = DICTS[lang] as Record<string, string>;
  return <>{dict[k] ?? en[k] ?? k}</>;
}

/** One sentence in three languages, switched on the client with no reload. */
export function L({ en: e, hi: h, gu: g }: { en: string; hi: string; gu: string }) {
  const { lang } = useLang();
  return <>{lang === "hi" ? h : lang === "gu" ? g : e}</>;
}

/** The chosen language, for composing a string with numbers in it. */
export function useLangText() {
  const { lang } = useLang();
  return (e: string, h: string, g: string) => (lang === "hi" ? h : lang === "gu" ? g : e);
}
