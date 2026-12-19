import { redirect } from "next/navigation";
import { requireContext } from "@/lib/auth/context";
import { isUsageAdmin, getCompanyUsageRows } from "@/lib/services/usage";
import { PageHeader, Table, Td, Badge, Notice } from "@/components/ui";

function statusTone(status: string): "gray" | "blue" | "amber" | "red" {
  if (status === "Active") return "blue";
  if (status === "Going quiet") return "amber";
  if (status === "Dormant") return "red";
  return "gray";
}

function statusLabel(status: string): string {
  // Plain words in the UI. English only here because the app does not yet ship
  // admin strings in the other two languages.
  return status;
}

export default async function AdminUsagePage() {
  const ctx = await requireContext();

  // Second gate, on the page itself, so the layout alone cannot leak data.
  if (!isUsageAdmin(ctx.email)) {
    redirect("/login");
  }

  const rows = await getCompanyUsageRows();

  const total = rows.length;
  const active = rows.filter((r) => r.status === "Active").length;
  const goingQuiet = rows.filter((r) => r.status === "Going quiet").length;
  const dormant = rows.filter((r) => r.status === "Dormant").length;
  const neverUsed = rows.filter((r) => r.status === "Never used").length;

  const summary = (
    <Notice tone={total === 0 ? "gray" : "blue"}>
      <span className="font-semibold">
        {total} {total === 1 ? "company" : "companies"}
      </span>{" "}
      · {active} active · {goingQuiet} going quiet · {dormant} dormant
      {neverUsed > 0 ? ` · ${neverUsed} never used` : ""}
    </Notice>
  );

  return (
    <>
      <PageHeader
        title="Company usage"
        subtitle="One row per company. Counts only — no broker business content, no amounts, no notes. Use the contact details to call a company when it goes quiet."
        actions={summary}
      />

      {rows.length === 0 ? (
        <Notice tone="gray">No companies found.</Notice>
      ) : (
        <Table
          head={[
            "Company",
            "Account owner",
            "Email",
            "Phone",
            "Signed up",
            "Last seen",
            "Active 7d",
            "Active 30d",
            "Shipments",
            "Payments",
            "Expenses",
            "People & trucks",
            "Status",
          ]}
        >
          {rows.map((r) => (
            <tr key={r.companyId}>
              <Td className="font-medium text-slate-900">{r.companyName}</Td>
              <Td>{r.ownerName}</Td>
              <Td>{r.ownerEmail ?? "—"}</Td>
              <Td>{r.ownerPhone ?? "—"}</Td>
              <Td>{r.signedUpAt ? new Date(r.signedUpAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) : "—"}</Td>
              <Td>{r.lastSeenAt ? new Date(r.lastSeenAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }) : "—"}</Td>
              <Td>{r.daysUsedLast7}</Td>
              <Td>{r.daysUsedLast30}</Td>
              <Td>{r.shipmentsThisMonth}</Td>
              <Td>{r.paymentsAndReceiptsThisMonth}</Td>
              <Td>{r.expensesThisMonth}</Td>
              <Td>{r.peopleAndTrucksThisMonth}</Td>
              <Td>
                <Badge tone={statusTone(r.status)}>{statusLabel(r.status)}</Badge>
              </Td>
            </tr>
          ))}
        </Table>
      )}

      <p className="mt-6 text-xs text-slate-500">
        Active = used in the last 7 days. Going quiet = used 8 to 21 days ago.
        Dormant = nothing for 22 days or more. Never used = no recorded activity yet.
      </p>
    </>
  );
}
