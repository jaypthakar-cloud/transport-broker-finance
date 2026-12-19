import { requireContext } from "@/lib/auth/context";
import { searchTrucks } from "@/lib/finance/trucks";
import { ownerBalances } from "@/lib/finance/reports";
import { addTruckAction } from "@/app/finance/data-actions";
import { FlashNotice } from "@/app/finance/flash-notice";
import { Card, EmptyLine, PageHeader, W } from "@/components/finance-ui";
import { L } from "@/components/t";
import { CheckForm, FieldError } from "@/components/form-check";
import { localizedMetadata } from "@/lib/finance/metadata";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Trucks", "ट्रक", "ટ્રક");
}

const field =
  "min-h-[44px] w-full rounded-lg border border-[#CBD5E1] bg-white px-3 text-base text-[#0F172A]";
const label = "mb-1 block text-base font-semibold text-[#334155]";

export default async function TrucksPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const ctx = await requireContext();
  const params = await searchParams;
  const [trucks, owners] = await Promise.all([
    searchTrucks(ctx, { limit: 200 }),
    ownerBalances(ctx),
  ]);

  return (
    <div className="flex flex-col gap-5">
      <FlashNotice ok={params.ok} error={params.error} />
      <PageHeader titleKey="trucks_title" subKey="trucks_sub" />

      <Card className="overflow-hidden">
        {trucks.length === 0 ? (
          <div className="px-5">
            <EmptyLine k="empty_trucks" />
          </div>
        ) : (
          <>
            <table className="hidden w-full lg:table">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-left">
                  {["truck_word", "owner_role", "truck_type", "phone_word"].map((k) => (
                    <th key={k} className="px-4 py-3 text-base font-semibold text-[#64748B]">
                      <W k={k} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {trucks.map((truck) => (
                  <tr key={truck.id} className="border-b border-[#F1F5F9] last:border-0">
                    <td className="px-4 py-3 text-base font-bold text-[#0F172A]">
                      {truck.registrationNumber}
                    </td>
                    <td className="px-4 py-3 text-base text-[#0F172A]">{truck.ownerName ?? "—"}</td>
                    <td className="px-4 py-3 text-base text-[#334155]">
                      {truck.vehicleType ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-base text-[#334155]">{truck.ownerPhone ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="divide-y divide-[#F1F5F9] px-4 lg:hidden">
              {trucks.map((truck) => (
                <li key={truck.id} className="py-3">
                  <p className="text-base font-bold text-[#0F172A]">{truck.registrationNumber}</p>
                  <p className="break-words text-[15px] text-[#64748B]">
                    {truck.ownerName ?? "—"}
                    {truck.ownerPhone ? ` · ${truck.ownerPhone}` : ""}
                  </p>
                  {truck.vehicleType ? (
                    <p className="text-[15px] text-[#64748B]">{truck.vehicleType}</p>
                  ) : null}
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="border-t border-[#E2E8F0] px-4 py-3 text-base text-[#64748B] sm:px-5">
          {trucks.length} <L en={trucks.length === 1 ? "truck" : "trucks"} hi="ट्रक" gu="ટ્રક" />
        </div>
      </Card>

      <Card className="p-4 sm:p-5">
        <h2 className="mb-3 text-xl font-bold text-[#0F172A]">
          <W k="add_truck" />
        </h2>
        <CheckForm
          action={addTruckAction}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2"
          rules={{
            registrationNumber: { maxLen: 24 },
            vehicleType: { maxLen: 80 },
          }}
        >
            <div>
              <label className={label} htmlFor="registrationNumber">
                <L en="Registration number" hi="रजिस्ट्रेशन नंबर" gu="રજિસ્ટ્રેશન નંબર" />
              </label>
              <input
                id="registrationNumber"
                name="registrationNumber"
                maxLength={24}
                placeholder="GJ-01-AB-1234"
                className={field}
              />
              <FieldError name="registrationNumber" />
            </div>
            <div>
              <label className={label} htmlFor="ownerContactId">
                <W k="owner_role" />
              </label>
              <select
                id="ownerContactId"
                name="ownerContactId"
                defaultValue=""
                className={field}
              >
                <option value="">
                  <L en="Select owner (optional)" hi="मालिक चुनें (ज़रूरी नहीं)" gu="માલિક પસંદ કરો (ફરજિયાત નહીં)" />
                </option>
                {owners.map((owner) => (
                  <option key={owner.id} value={owner.id}>
                    {owner.name} · {owner.phone}
                  </option>
                ))}
              </select>
              <FieldError name="ownerContactId" />
            </div>
            <div>
              <label className={label} htmlFor="vehicleType">
                <W k="truck_type" />
              </label>
              <input id="vehicleType" name="vehicleType" maxLength={80} className={field} />
              <FieldError name="vehicleType" />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                className="min-h-[44px] rounded-lg bg-[#1D4ED8] px-5 text-base font-semibold text-white"
              >
                <W k="save" />
              </button>
            </div>
        </CheckForm>
      </Card>

    </div>
  );
}
