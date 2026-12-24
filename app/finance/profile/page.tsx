import { Card, PageHeader, W } from "@/components/finance-ui";
import { btnSecondary } from "@/lib/finance/ui-classes";
import { requireContext } from "@/lib/auth/context";
import { L } from "@/components/t";
import Link from "next/link";
import { FlashNotice } from "@/app/finance/flash-notice";
import { localizedMetadata } from "@/lib/finance/metadata";

export const dynamic = "force-dynamic";
export function generateMetadata() {
  return localizedMetadata("Profile & settings", "प्रोफ़ाइल और सेटिंग", "પ્રોફાઇલ અને સેટિંગ");
}

const PHONE = "6358732300";
const WHATSAPP = "916358732300";

const answerRow = "flex flex-col gap-2 border-t border-[#F1F5F9] px-4 py-4 sm:px-5";

export default async function FinanceProfilePage() {
  const ctx = await requireContext();
  const name = ctx.personName ?? ctx.email.split("@")[0];

  const rows = [
    { key: "name", value: name },
    { key: "email", value: ctx.email },
    { key: "company", value: ctx.orgName },
  ];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader titleKey="profile_title" subKey="profile_sub" />

      <Card className="p-4 sm:p-5">
        <div className="flex items-center gap-4">
          <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-[#1D4ED8] text-xl font-bold text-white">
            {name
              .split(" ")
              .map((part) => part[0])
              .join("")
              .slice(0, 2)
              .toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className="break-words text-[22px] font-bold text-[#0F172A]">{name}</p>
            <p className="break-all text-base text-[#64748B]">{ctx.email}</p>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden">
        <h2 className="border-b border-[#E2E8F0] px-4 py-3 text-xl font-bold text-[#0F172A] sm:px-5">
          <W k="business_details" />
        </h2>
        <dl className="divide-y divide-[#F1F5F9]">
          {rows.map((row) => (
            <div
              key={row.key}
              className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5"
            >
              <dt className="text-base text-[#64748B]">
                <W k={row.key} />
              </dt>
              <dd className="break-words text-base font-semibold text-[#0F172A]">{row.value}</dd>
            </div>
          ))}
          <div className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-5">
            <dt className="text-base text-[#64748B]">
              <W k="language" />
            </dt>
            <dd className="text-base font-semibold text-[#0F172A]">
              <L
                en="Change it from the top bar"
                hi="ऊपर की पट्टी से बदलें"
                gu="ઉપરની પટ્ટીમાંથી બદલો"
              />
            </dd>
          </div>
        </dl>
      </Card>

      <div>
        <Link href="/finance/start" className={btnSecondary}>
          <L en="Getting started" hi="शुरुआत करें" gu="શરૂઆત કરો" />
        </Link>
      </div>

      {/* Help: its own block, apart from the account details above. */}
      <Card className="overflow-hidden border-2 border-blue-200">
        <h2 className="border-b border-blue-200 bg-blue-50 px-4 py-3 text-xl font-bold text-blue-900 sm:px-5">
          <L en="Help" hi="मदद" gu="મદદ" />
        </h2>

        <div className="flex flex-col gap-3 px-4 py-4 sm:px-5">
          <a
            href={`tel:${PHONE}`}
            className="flex min-h-[56px] items-center justify-center rounded-xl bg-[#1D4ED8] px-4 text-lg font-bold text-white"
          >
            <L en="Call us: 6358732300" hi="कॉल करें: 6358732300" gu="કૉલ કરો: 6358732300" />
          </a>
          <a
            href={`https://wa.me/${WHATSAPP}`}
            className="flex min-h-[56px] items-center justify-center rounded-xl border-2 border-[#1D4ED8] bg-white px-4 text-lg font-bold text-[#1D4ED8]"
          >
            <L en="WhatsApp us" hi="WhatsApp करें" gu="WhatsApp કરો" />
          </a>
          <p className="text-base text-[#64748B]">
            <L
              en="We reply in Hindi, Gujarati or English."
              hi="हम हिंदी, गुजराती या अंग्रेज़ी में जवाब देते हैं।"
              gu="અમે હિન્દી, ગુજરાતી અથવા અંગ્રેજીમાં જવાબ આપીએ છીએ."
            />
          </p>
        </div>

        <div className={answerRow}>
          <p className="text-lg font-bold text-[#0F172A]">
            <L
              en="How do I add a truck owner?"
              hi="ट्रक मालिक कैसे जोड़ें?"
              gu="ટ્રક માલિક કેવી રીતે ઉમેરવો?"
            />
          </p>
          <p className="text-base text-[#334155]">
            <L
              en="Open Owners and type his name and phone. Save."
              hi="मालिक खोलें और उसका नाम और फोन लिखें। सहेजें।"
              gu="માલિકો ખોલો અને તેનું નામ તથા ફોન લખો. સાચવો."
            />
          </p>
          <Link href="/finance/owners" className={`${btnSecondary} self-start`}>
            <L en="Open Owners" hi="मालिक खोलें" gu="માલિકો ખોલો" />
          </Link>
        </div>

        <div className={answerRow}>
          <p className="text-lg font-bold text-[#0F172A]">
            <L en="How do I add a trip?" hi="भाड़ा कैसे जोड़ें?" gu="ભાડું કેવી રીતે ઉમેરવું?" />
          </p>
          <p className="text-base text-[#334155]">
            <L
              en="Open New shipment, pick the dealer, the owner and the truck, then save."
              hi="नया भाड़ा खोलें, ग्राहक, मालिक और ट्रक चुनें, फिर सहेजें।"
              gu="નવું ભાડું ખોલો, ગ્રાહક, માલિક અને ટ્રક પસંદ કરો, પછી સાચવો."
            />
          </p>
          <Link href="/finance/shipments/new" className={`${btnSecondary} self-start`}>
            <L en="Add a trip" hi="भाड़ा जोड़ें" gu="ભાડું ઉમેરો" />
          </Link>
        </div>

        <div className={answerRow}>
          <p className="text-lg font-bold text-[#0F172A]">
            <L
              en="How do I record money received?"
              hi="मिला हुआ पैसा कैसे दर्ज करें?"
              gu="મળેલા પૈસા કેવી રીતે નોંધવા?"
            />
          </p>
          <p className="text-base text-[#334155]">
            <L
              en="Open Money, choose the dealer and the trip, type the amount, save."
              hi="पैसे खोलें, ग्राहक और भाड़ा चुनें, रकम लिखें, सहेजें।"
              gu="પૈસા ખોલો, ગ્રાહક અને ભાડું પસંદ કરો, રકમ લખો, સાચવો."
            />
          </p>
          <Link href="/finance/money" className={`${btnSecondary} self-start`}>
            <L en="Open Money" hi="पैसे खोलें" gu="પૈસા ખોલો" />
          </Link>
        </div>

        <div className={answerRow}>
          <p className="text-lg font-bold text-[#0F172A]">
            <L
              en="How do I change the language?"
              hi="भाषा कैसे बदलें?"
              gu="ભાષા કેવી રીતે બદલવી?"
            />
          </p>
          <p className="text-base text-[#334155]">
            <L
              en="Tap the language button at the top of every screen. The app remembers it."
              hi="हर स्क्रीन के ऊपर भाषा का बटन दबाएं। ऐप इसे याद रखेगा।"
              gu="દરેક સ્ક્રીનની ઉપર ભાષાનું બટન દબાવો. એપ તેને યાદ રાખશે."
            />
          </p>
        </div>
      </Card>

      <FlashNotice />
    </div>
  );
}
