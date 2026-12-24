import { requireContext } from "@/lib/auth/context";
import { listDrivers } from "@/lib/finance/drivers";
import { Card, EmptyLine, PageHeader, StatusPill, W } from "@/components/finance-ui";
import { localizedMetadata } from "@/lib/finance/metadata";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Drivers", "ड्राइवर", "ડ્રાઇવર");
}

export default async function DriversPage() {
  const ctx = await requireContext();
  const drivers = await listDrivers(ctx);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader titleKey="drivers_title" subKey="drivers_sub" />

      <Card className="overflow-hidden">
        {drivers.length === 0 ? (
          <div className="px-5">
            <EmptyLine k="empty_drivers" />
          </div>
        ) : (
          <>
            <table className="hidden w-full lg:table">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-left">
                  {["name", "phone_word", "status"].map((k) => (
                    <th key={k} className="px-5 py-3 text-base font-semibold text-[#64748B]">
                      <W k={k} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {drivers.map((driver) => (
                  <tr key={driver.id} className="border-b border-[#F1F5F9] last:border-0">
                    <td className="px-5 py-3 text-base font-semibold text-[#0F172A]">
                      {driver.name}
                    </td>
                    <td className="px-5 py-3 text-base text-[#334155]">{driver.phone}</td>
                    <td className="px-5 py-3">
                      <StatusPill
                        status={driver.status === "available" ? "available" : "on_trip"}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="divide-y divide-[#F1F5F9] px-5 lg:hidden">
              {drivers.map((driver) => (
                <li key={driver.id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="break-words text-base font-semibold text-[#0F172A]">
                      {driver.name}
                    </p>
                    <p className="text-[15px] text-[#64748B]">{driver.phone}</p>
                  </div>
                  <StatusPill status={driver.status === "available" ? "available" : "on_trip"} />
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}
