"use client";

import { useState } from "react";
import { useLangText } from "@/components/t";
import { CheckForm, FieldError } from "@/components/form-check";
import { btnPrimary, btnSecondary } from "@/lib/finance/ui-classes";
import { savePersonAction } from "../data-actions";

type Role = "truck_owner" | "dealer";
const field = "mt-1 block min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base font-normal";

export function AddPersonForm({ only }: { only?: Role }) {
  const text = useLangText();
  const [role, choose] = useState<Role | null>(null);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [company, setCompany] = useState("");
  const [both, setBoth] = useState(false);

  function close() {
    choose(null);
    setName("");
    setPhone("");
    setCompany("");
    setBoth(false);
    setError("");
  }

  async function save(data: FormData) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await savePersonAction(data);
      if ("error" in result) {
        setError(result.error);
      } else {
        setSaved(result.name);
        close();
      }
    } catch {
      setError(text("Could not confirm save. Check your contacts.", "सेव की पुष्टि नहीं हुई। संपर्क देखें।", "સેવ થયાની ખાતરી થઈ નથી. સંપર્કો જુઓ."));
    } finally {
      setBusy(false);
    }
  }

  const addOwner = text("Add truck owner", "ट्रक मालिक जोड़ें", "ટ્રક માલિક ઉમેરો");
  const addDealer = text("Add dealer", "डीलर जोड़ें", "ડીલર ઉમેરો");
  const dealer = role === "dealer";

  if (!role) {
    const choices: Role[] = only ? [only] : ["truck_owner", "dealer"];
    return (
      <div>
        {saved && (
          <p role="status" className="mb-2 break-words font-semibold text-green-800">
            ✓ {saved} · {text("Saved", "सेव हो गया", "સેવ થઈ ગયું")}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {choices.map((choice) => (
            <button key={choice} type="button"
              className={only ? btnPrimary : btnSecondary + " grow sm:grow-0"}
              onClick={() => { setSaved(""); choose(choice); }}>
              <span aria-hidden="true">+</span>
              {choice === "dealer" ? addDealer : addOwner}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <CheckForm action={save} rules={{ name: { required: true }, phone: { phone: true } }}
      className="max-w-xl rounded-2xl border border-slate-200 bg-white p-4 text-base text-slate-900">
      <fieldset disabled={busy} className="grid min-w-0 gap-4">
        <legend className="mb-3 text-xl font-bold">{dealer ? addDealer : addOwner}</legend>
        <input type="hidden" name="role" value={both ? "both" : role} />
        <div>
          <label className="block font-semibold">
            {dealer ? text("Dealer or company name", "डीलर या कंपनी का नाम", "ડીલર કે કંપનીનું નામ")
              : text("Truck owner’s name", "ट्रक मालिक का नाम", "ટ્રક માલિકનું નામ")}
            <input name="name" autoFocus required maxLength={120} className={field}
              value={name} onChange={e => setName(e.target.value)} />
          </label>
          <FieldError name="name" />
        </div>
        <div>
          <label className="block font-semibold">
            {text("Phone (optional)", "फ़ोन (वैकल्पिक)", "ફોન (વૈકલ્પિક)")}
            <input name="phone" type="tel" inputMode="tel" maxLength={20} className={field}
              value={phone} onChange={e => setPhone(e.target.value)} />
          </label>
          <FieldError name="phone" />
        </div>
        <details>
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-blue-700">
            {text("More details (optional)", "और जानकारी (वैकल्पिक)", "વધુ માહિતી (વૈકલ્પિક)")}
          </summary>
          <label className="block font-semibold">
            {text("Company name", "कंपनी का नाम", "કંપનીનું નામ")}
            <input name="companyName" maxLength={120} className={field}
              value={company} onChange={e => setCompany(e.target.value)} />
          </label>
          <label className="mt-2 flex min-h-11 items-center gap-2">
            <input type="checkbox" className="size-5" checked={both} onChange={e => setBoth(e.target.checked)} />
            {dealer ? text("Also a truck owner", "ट्रक मालिक भी हैं", "ટ્રક માલિક પણ છે")
              : text("Also a dealer", "डीलर भी हैं", "ડીલર પણ છે")}
          </label>
        </details>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={btnPrimary + " grow"}>
            {busy ? text("Saving…", "सेव हो रहा है…", "સેવ થઈ રહ્યું છે…") : text("Save", "सेव करें", "સેવ કરો")}
          </button>
          <button type="button" className={btnSecondary} onClick={close}>
            {text("Cancel", "रद्द करें", "રદ કરો")}
          </button>
        </div>
      </fieldset>
    </CheckForm>
  );
}
