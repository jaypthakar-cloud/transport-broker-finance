"use client";

/**
 * Small form checker for every data entry form.
 *
 * On submit it reads the form, checks the rules and, when something is
 * missing or wrong, stops the submit and shows a sentence in the language on
 * the screen under each bad field. Everything the user typed stays.
 */

import { createContext, useContext, useState, type ReactNode } from "react";
import { useLangText } from "@/components/t";

export interface FieldRule {
  /** Empty is not allowed. */
  required?: boolean;
  /** A dropdown must have a chosen value. */
  select?: boolean;
  /** Rupees: a number above zero. */
  amount?: boolean;
  /** At least 10 digits. */
  phone?: boolean;
  /** Must be a date when filled. */
  date?: boolean;
  /** Longest allowed text. */
  maxLen?: number;
}

export type RuleSet = Record<string, FieldRule>;

const ErrorContext = createContext<{
  errors: Record<string, string>;
  text: (en: string, hi: string, gu: string) => string;
} | null>(null);

function days(value: string): number {
  return value.replace(/\D/g, "").length;
}

export function CheckForm({
  action,
  rules = {},
  className,
  children,
}: {
  action: (formData: FormData) => void | Promise<void>;
  rules?: RuleSet;
  className?: string;
  children: ReactNode;
}) {
  const text = useLangText();
  const [errors, setErrors] = useState<Record<string, string>>({});

  const check = (data: FormData): Record<string, string> => {
    const found: Record<string, string> = {};
    for (const [name, rule] of Object.entries(rules)) {
      const raw = data.get(name);
      const value = typeof raw === "string" ? raw.trim() : "";
      if (rule.required && value === "") {
        found[name] = rule.select
          ? text("Choose one option.", "एक विकल्प चुनें।", "એક વિકલ્પ પસંદ કરો.")
          : text("Fill this field.", "यह जानकारी भरें।", "આ માહિતી ભરો.");
        continue;
      }
      if (value === "") continue;
      if (rule.amount && !(Number(value) > 0)) {
        found[name] = text(
          "Enter an amount above zero.",
          "शून्य से ज़्यादा रकम डालें।",
          "શૂન્યથી વધુ રકમ દાખલ કરો.",
        );
      } else if (rule.phone && days(value) < 10) {
        found[name] = text(
          "Enter a phone number with at least 10 digits.",
          "कम से कम 10 अंकों का फोन नंबर डालें।",
          "ઓછામાં ઓછા 10 અંકનો ફોન નંબર દાખલ કરો.",
        );
      } else if (rule.date && Number.isNaN(new Date(value).getTime())) {
        found[name] = text("Choose a date.", "तारीख चुनें।", "તારીખ પસંદ કરો.");
      } else if (rule.maxLen && value.length > rule.maxLen) {
        found[name] = text("This is too long.", "यह बहुत लंबा है।", "આ ખૂબ લાંબું છે.");
      }
    }
    return found;
  };

  return (
    <ErrorContext.Provider value={{ errors, text }}>
      <form
        noValidate
        action={action}
        className={className}
        onSubmit={(event) => {
          const found = check(new FormData(event.currentTarget));
          const names = Object.keys(found);
          setErrors(found);
          if (names.length > 0) {
            event.preventDefault();
            const first = event.currentTarget.querySelector<HTMLElement>(
              `[name="${names[0]}"]`,
            );
            first?.focus();
            first?.scrollIntoView({ block: "center", behavior: "smooth" });
          }
        }}
      >
        {children}
      </form>
    </ErrorContext.Provider>
  );
}

/** The message under one field. Renders nothing when the field is fine. */
export function FieldError({ name }: { name: string }) {
  const context = useContext(ErrorContext);
  const message = context?.errors[name];
  if (!message) return null;
  return (
    <p role="alert" className="mt-1 text-base font-semibold text-[#B91C1C]">
      {message}
    </p>
  );
}
