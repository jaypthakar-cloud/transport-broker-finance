import { readAdminCookie } from "@/lib/admin/auth";
import { getBrokerExportRows } from "@/lib/admin/console";

export const dynamic = "force-dynamic";

function cell(value: string | number | null): string {
  const text = value == null ? "" : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function day(value: string | null): string {
  if (!value) return "";
  const text = String(value);
  return text.slice(0, 10);
}

/** CSV of the broker list. Owner console only. */
export async function GET(): Promise<Response> {
  const admin = await readAdminCookie();
  if (!admin) {
    return new Response("Not found", { status: 401 });
  }

  const rows = await getBrokerExportRows();
  const header = [
    "name",
    "owner",
    "phone",
    "email",
    "signed up",
    "last seen",
    "plan",
    "paid until",
    "trips count",
    "payments count",
  ];

  const lines = [
    header.map(cell).join(","),
    ...rows.map((row) =>
      [
        row.companyName,
        row.ownerName,
        row.phone,
        row.email,
        day(row.signedUpAt),
        day(row.lastSeenAt),
        row.plan,
        row.paidUntil,
        row.trips,
        row.payments,
      ]
        .map(cell)
        .join(","),
    ),
  ];

  return new Response(`\uFEFF${lines.join("\r\n")}`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="brokers.csv"',
      "cache-control": "no-store",
    },
  });
}
