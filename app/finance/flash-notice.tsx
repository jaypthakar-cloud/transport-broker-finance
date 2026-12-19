"use client";

import { Notice } from "@/components/ui";
import { createTranslator, en } from "@/lib/finance/translations";
import { useLang } from "@/components/lang-provider";

/**
 * The one-line message after a form. `ok` is a translation key from the
 * server action; unknown values are ignored so a hand-written URL cannot
 * put text on the page. The message follows the language chosen on the client.
 */
export function FlashNotice({
  ok,
  error,
}: {
  ok?: string;
  error?: string;
  /** Kept for older callers; the language now comes from the client. */
  lang?: unknown;
}) {
  const { lang } = useLang();
  if (error) {
    return (
      <div className="mt-4">
        <Notice tone="red">{error}</Notice>
      </div>
    );
  }
  if (!ok || !(ok in en)) return null;
  const { t } = createTranslator(lang);
  return (
    <div className="mt-4">
      <Notice tone="green">{t(ok)}</Notice>
    </div>
  );
}
