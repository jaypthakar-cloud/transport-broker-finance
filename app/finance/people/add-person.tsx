import { W } from "@/components/finance-ui";
import { L } from "@/components/t";
import { addOwnerAction } from "@/app/finance/data-actions";
import { CheckForm, FieldError } from "@/components/form-check";

const field =
  "min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-base text-[#0F172A]";
const label = "mb-1 block text-base font-semibold text-[#334155]";

/** Add a dealer, a truck owner or both. Same action as the old owner form. */
export function AddPersonForm() {
  return (
    <CheckForm
      action={addOwnerAction}
      className="grid grid-cols-1 gap-4 sm:grid-cols-2"
      rules={{
        name: { maxLen: 120 },
        phone: { phone: true, maxLen: 20 },
        companyName: { maxLen: 120 },
      }}
    >
      <div>
        <label className={label} htmlFor="name">
          <W k="name" />
        </label>
        <input id="name" name="name" maxLength={120} className={field} />
        <FieldError name="name" />
      </div>
      <div>
        <label className={label} htmlFor="phone">
          <W k="phone_word" />
        </label>
        <input id="phone" name="phone" inputMode="tel" maxLength={20} className={field} />
        <FieldError name="phone" />
      </div>
      <div>
        <label className={label} htmlFor="companyName">
          <W k="company" />
        </label>
        <input id="companyName" name="companyName" maxLength={120} className={field} />
        <FieldError name="companyName" />
      </div>
      <div>
        <label className={label} htmlFor="role">
          <W k="role" />
        </label>
        <select id="role" name="role" defaultValue="truck_owner" className={field}>
          <option value="truck_owner">
            <L en="Truck owner" hi="ट्रक मालिक" gu="ટ્રક માલિક" />
          </option>
          <option value="dealer">
            <L en="Dealer" hi="ग्राहक" gu="ગ્રાહક" />
          </option>
          <option value="both">
            <L en="Dealer and truck owner" hi="ग्राहक और ट्रक मालिक" gu="ગ્રાહક અને ટ્રક માલિક" />
          </option>
        </select>
        <FieldError name="role" />
      </div>
      <div className="sm:col-span-2">
        <button
          type="submit"
          className="min-h-[44px] rounded-lg bg-[#1D4ED8] px-5 text-base font-semibold text-white"
        >
          <W k="save" />
        </button>
      </div>
    </CheckForm>
  );
}
