import { cookies } from "next/headers";
import type { Metadata } from "next";
import { getLanguageFromCookie } from "./translations";

/** Browser tab title in the language chosen by the user. */
export async function localizedMetadata(
  en: string,
  hi: string,
  gu: string,
): Promise<Metadata> {
  const cookieStore = await cookies();
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  return { title: `${lang === "hi" ? hi : lang === "gu" ? gu : en} · HISAAB` };
}
