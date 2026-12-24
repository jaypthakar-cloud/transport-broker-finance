import { AddPersonForm } from "@/app/finance/people/add-person";
import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { dealerBalances } from "@/lib/finance/reports";
import { EmptyLine, PageHeader, W } from "@/components/finance-ui";
import { money } from "@/lib/finance/amount";
import { Card } from "@/components/finance-ui";
import { WhatsAppButton } from "@/components/whatsapp-button";
import { localizedMetadata } from "@/lib/finance/metadata";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Dealers", "डीलर", "ડીલર");
}

export default async function DealersPage() {
  const ctx = await requireContext();
  const dealers = await dealerBalances(ctx);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader titleKey="dealers_title" subKey="dealers_sub" />

      <AddPersonForm only="dealer" />
      <Card className="overflow-hidden">
        {dealers.length === 0 ? (
          <div className="px-5">
            <EmptyLine k="empty_dealers" />
          </div>
        ) : (
          <>
            <table className="hidden w-full lg:table">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-left">
                  {["name", "phone_word", "to_receive", "send_word"].map((k) => (
                    <th key={k} className="px-5 py-3 text-base font-semibold text-[#64748B]">
                      <W k={k} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dealers.map((dealer) => (
                  <tr key={dealer.id} className="border-b border-[#F1F5F9] last:border-0">
                    <td className="px-5 py-3">
                      <Link
                        href={`/finance/people/${dealer.id}`}
                        className="text-base font-semibold text-[#1D4ED8] hover:underline"
                      >
                        {dealer.name}
                      </Link>
                    </td>
                    <td className="px-5 py-3 text-base text-[#334155]">{dealer.phone}</td>
                    <td className="tabular px-5 py-3 text-base font-semibold text-[#047857]">
                      ₹{money(dealer.receivablePaise)}
                    </td>
                    <td className="px-5 py-3">
                      <WhatsAppButton
                        kind="dealer"
                        companyName={ctx.orgName}
                        phone={dealer.phone}
                        name={dealer.name}
                        toGetPaise={dealer.receivablePaise}
                        receivedPaise={dealer.receivedPaise}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="divide-y divide-[#F1F5F9] px-5 lg:hidden">
              {dealers.map((dealer) => (
                <li key={dealer.id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link
                        href={`/finance/people/${dealer.id}`}
                        className="break-words text-base font-semibold text-[#1D4ED8]"
                      >
                        {dealer.name}
                      </Link>
                      <p className="text-[15px] text-[#64748B]">{dealer.phone}</p>
                    </div>
                    <p className="tabular shrink-0 text-base font-bold text-[#047857]">
                      ₹{money(dealer.receivablePaise)}
                    </p>
                  </div>
                  <div className="mt-2">
                    <WhatsAppButton
                      kind="dealer"
                      companyName={ctx.orgName}
                      phone={dealer.phone}
                      name={dealer.name}
                      toGetPaise={dealer.receivablePaise}
                      receivedPaise={dealer.receivedPaise}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </div>
  );
}
