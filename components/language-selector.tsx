"use client";

import { useState } from "react";
import { setSavedLanguage, type Language } from "@/lib/finance/translations";
import { FinanceIcon } from "@/components/finance-icon";

const LANGS: { code: Language; label: string; title: string }[] = [
  { code: "en", label: "English", title: "English" },
  { code: "hi", label: "हिंदी", title: "हिंदी" },
  { code: "gu", label: "ગુજરાતી", title: "ગુજરાતી" },
];

const LANG_SHORT: Record<Language, string> = {
  en: "English",
  hi: "हिंदी",
  gu: "ગુજરાતી",
};

export function LanguageSelector({ language = "en" }: { language?: Language }) {
  const [current, setCurrent] = useState<Language>(language);
  const [open, setOpen] = useState(false);

  const handleSelect = (code: Language) => {
    setSavedLanguage(code);
    setCurrent(code);
    setOpen(false);
    window.location.reload();
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="inline-flex items-center justify-center gap-1 min-h-[36px] px-3 py-1 rounded bg-white text-slate-900 border border-cbd5e1 font-semibold text-sm transition-colors duration-100 hover:bg-slate-50"
      >
        <FinanceIcon name="translate" size={18} className="text-blue-600" />
        <span className="font-bold">{LANG_SHORT[current]}</span>
        <FinanceIcon name="chevron" size={14} className="text-slate-400" />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-1 w-40 bg-white border border-cbd5e1 rounded-lg shadow-sm py-1 z-40" role="listbox">
          {LANGS.map(({ code, label, title }) => {
            const active = current === code;
            return (
              <button
                key={code}
                type="button"
                role="option"
                aria-selected={active}
                onClick={() => handleSelect(code)}
                title={title}
                className={
                  active
                    ? "w-full text-left px-4 py-2 font-semibold text-blue-700 bg-blue-100 hover:bg-white flex items-center justify-between"
                    : "w-full text-left px-4 py-2 font-medium text-slate-700 hover:bg-slate-50 flex items-center justify-between"
                }
              >
                <span>{label}</span>
                {active && (
                  <FinanceIcon name="check" size={16} className="text-blue-600" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
