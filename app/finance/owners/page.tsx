import Link from "next/link";
import { requireContext } from "@/lib/auth/context";
import { ownerBalances } from "@/lib/finance/reports";
import { FlashNotice } from "@/app/finance/flash-notice";
import { Card, EmptyLine, PageHeader, W } from "@/components/finance-ui";
import { money } from "@/lib/finance/amount";
import { AddPersonForm } from "@/app/finance/people/add-person";
import { L } from "@/components/t";
import { WhatsAppButton } from "@/components/whatsapp-button";
import { localizedMetadata } from "@/lib/finance/metadata";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Truck owners", "ट्रक मालिक", "ટ્રક માલિકો");
}

export default async function OwnersPage() {
  const ctx = await requireContext();
  const owners = await ownerBalances(ctx);

  return (
    <div className="flex flex-col gap-5">
      <FlashNotice />
      <PageHeader titleKey="owners_title" subKey="owners_sub" />

      <Card className="overflow-hidden">
        {owners.length === 0 ? (
          <div className="px-5">
            <EmptyLine k="empty_owners" />
          </div>
        ) : (
          <>
            <table className="hidden w-full lg:table">
              <thead>
                <tr className="border-b border-[#E2E8F0] text-left">
                  {["owner_role", "phone_word", "to_receive", "to_pay", "send_word"].map((k) => (
                    <th key={k} className="px-4 py-3 text-base font-semibold text-[#64748B]">
                      <W k={k} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {owners.map((owner) => (
                  <tr key={owner.id} className="border-b border-[#F1F5F9] last:border-0">
                    <td className="px-4 py-3">
                      <Link
                        href={`/finance/people/${owner.id}`}
                        className="text-base font-semibold text-[#1D4ED8] hover:underline"
                      >
                        {owner.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-base text-[#334155]">{owner.phone}</td>
                    <td className="tabular px-4 py-3 text-base font-semibold text-[#047857]">
                      ₹{money(owner.receivablePaise)}
                    </td>
                    <td className="tabular px-4 py-3 text-base font-semibold text-[#B91C1C]">
                      ₹{money(owner.payablePaise)}
                    </td>
                    <td className="px-4 py-3">
                      <WhatsAppButton
                        kind="owner"
                        companyName={ctx.orgName}
                        phone={owner.phone}
                        name={owner.name}
                        toPayPaise={owner.payablePaise}
                        paidPaise={owner.paidPaise}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <ul className="divide-y divide-[#F1F5F9] px-4 lg:hidden">
              {owners.map((owner) => (
                <li key={owner.id} className="py-3">
                  <Link href={`/finance/people/${owner.id}`} className="block">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-base font-semibold text-[#0F172A]">
                          {owner.name}
                        </p>
                        <p className="text-[15px] text-[#64748B]">{owner.phone}</p>
                      </div>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-5 text-[15px] text-[#64748B]">
                      <span>
                        <W k="to_receive" />{" "}
                        <span className="font-semibold text-[#047857]">
                          ₹{money(owner.receivablePaise)}
                        </span>
                      </span>
                      <span>
                        <W k="to_pay" />{" "}
                        <span className="font-semibold text-[#B91C1C]">
                          ₹{money(owner.payablePaise)}
                        </span>
                      </span>
                    </div>
                  </Link>
                  <div className="mt-2">
                    <WhatsAppButton
                      kind="owner"
                      companyName={ctx.orgName}
                      phone={owner.phone}
                      name={owner.name}
                      toPayPaise={owner.payablePaise}
                      paidPaise={owner.paidPaise}
                    />
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}

        <div className="border-t border-[#E2E8F0] px-4 py-3 text-base text-[#64748B] sm:px-5">
          <W k="showing" /> {owners.length}
        </div>
      </Card>

      <Card className="p-4 sm:p-5">
        <h2 className="mb-3 text-xl font-bold text-[#0F172A]">
          <L en="Add a person" hi="नया व्यक्ति जोड़ें" gu="નવી વ્યક્તિ ઉમેરો" />
        </h2>
        <AddPersonForm />
      </Card>

    </div>
  );
}
