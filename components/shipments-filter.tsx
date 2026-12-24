"use client";

import { useLang } from "@/components/lang-provider";
import { useLangText } from "@/components/t";

/** Search and status filter for the shipments page. Text follows the language. */
export function ShipmentsFilter({
  q,
  status,
}: {
  q?: string;
  status?: string;
}) {
  const { lang } = useLang();
  const text = useLangText();

  const statuses = [
    { value: "in_transit", label: text("On the way", "रास्ते में", "રસ્તામાં") },
    { value: "delivered", label: text("Delivered", "पहुंचा", "પહોંચ્યું") },
    { value: "completed", label: text("Completed", "पूरा हुआ", "પૂર્ણ") },
    { value: "draft", label: text("Draft", "मसौदा", "ડ્રાફ્ટ") },
    { value: "cancelled", label: text("Cancelled", "रद्द", "રદ") },
  ];

  return (
    <form className="flex flex-col gap-2">
      <input
        name="q"
        defaultValue={q}
        key={`q-${lang}`}
        aria-label={text("Search", "खोजें", "શોધો")}
        placeholder={text(
          "Search by reference, truck or name",
          "संदर्भ, ट्रक या नाम से खोजें",
          "સંદર્ભ, ટ્રક કે નામ વડે શોધો",
        )}
        className="min-h-[48px] w-full rounded-lg border border-[#CBD5E1] bg-white px-4 text-base text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
      />
      <div className="flex items-center gap-2">
        <select
          name="status"
          defaultValue={status ?? ""}
          key={`s-${lang}`}
          aria-label={text("Status", "स्थिति", "સ્થિતિ")}
          className="min-h-[48px] flex-1 rounded-lg border border-[#CBD5E1] bg-white px-3 text-base text-slate-900 outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-100"
        >
          <option value="">{text("All statuses", "सभी स्थितियां", "બધી સ્થિતિઓ")}</option>
          {statuses.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="min-h-[48px] shrink-0 rounded-lg bg-blue-700 px-5 text-base font-bold text-white hover:bg-blue-800"
        >
          {text("Search", "खोजें", "શોધો")}
        </button>
      </div>
    </form>
  );
}
