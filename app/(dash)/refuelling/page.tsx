import { requireContext } from "@/lib/auth/context";
import { listRefuels, refuelTotals } from "@/lib/services/refuelling";
import { listVehicles } from "@/lib/services/vehicles";
import { listDrivers } from "@/lib/services/drivers";
import { Flash } from "@/components/flash";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  PageHeader,
  Select,
  Stat,
  Table,
  Td,
} from "@/components/ui";
import { createRefuelAction, reviewRefuelAction } from "../actions";
import {
  formatCurrency,
  formatDateTime,
  formatLitres,
  formatNumber,
  formatPercent,
  formatSignedLitres,
  toDateTimeLocalInput,
} from "@/lib/format";

export const metadata = { title: "Refuelling · Fleet Fuel Intelligence" };

const STATUS_TONE = {
  verified: "green",
  mismatch: "red",
  pending_verification: "amber",
  rejected: "gray",
} as const;

export default async function RefuellingPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; error?: string; vehicle?: string }>;
}) {
  const ctx = await requireContext();
  const params = await searchParams;

  const [vehicles, drivers, refuels, totals] = await Promise.all([
    listVehicles(ctx),
    listDrivers(ctx),
    listRefuels(ctx, { vehicleId: params?.vehicle, limit: 100 }),
    refuelTotals(ctx, 30),
  ]);

  const mismatches = refuels.filter((r) => r.verificationStatus === "mismatch").length;
  const pending = refuels.filter((r) => r.verificationStatus === "pending_verification").length;

  return (
    <>
      <PageHeader
        title="Refuelling"
        subtitle="Claimed litres are compared with the measured rise in tank level around the event. A mismatch is flagged for review — pumps, air pockets and calibration drift can all cause one."
      />
      <Flash ok={params?.ok} error={params?.error} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Refuelling (30 days)" value={formatLitres(totals.litres, 0)} hint={`${totals.count} events`} />
        <Stat label="Spend (30 days)" value={formatCurrency(totals.amount)} hint="From recorded price per litre" />
        <Stat label="Mismatches" value={formatNumber(mismatches)} hint="Claim did not match the tank" tone={mismatches > 0 ? "red" : "gray"} />
        <Stat label="Awaiting verification" value={formatNumber(pending)} hint="No fuel reading around the event yet" />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Card
          title="Refuelling history"
          subtitle="Measured quantity comes from fuel readings before and after the event"
          className="xl:col-span-2"
          padded={false}
        >
          <div className="p-4 sm:p-5">
            {refuels.length === 0 ? (
              <EmptyState
                title="No refuelling recorded"
                description="Record the first event with the claimed litres from the receipt. Verification happens automatically once fuel readings exist around that time."
              />
            ) : (
              <Table head={["When", "Vehicle", "Location", "Claimed", "Measured", "Difference", "Amount", "Status", ""]}>
                {refuels.map((refuel) => (
                  <tr key={refuel.id}>
                    <Td className="whitespace-nowrap text-xs">{formatDateTime(refuel.occurredAt)}</Td>
                    <Td>
                      <div className="text-xs font-medium text-slate-800">{refuel.registrationNumber}</div>
                      <div className="text-[11px] text-slate-500">{refuel.driverName ?? "—"}</div>
                    </Td>
                    <Td className="text-xs">{refuel.locationText ?? "—"}</Td>
                    <Td className="tabular">{formatLitres(refuel.claimedLitres, 0)}</Td>
                    <Td className="tabular">{formatLitres(refuel.measuredLitres, 0)}</Td>
                    <Td className="tabular">
                      <span className={refuel.varianceLitres && refuel.varianceLitres > 0 ? "font-medium text-red-600" : ""}>
                        {formatSignedLitres(refuel.varianceLitres, 0)}
                      </span>
                      {refuel.variancePercent !== null ? (
                        <div className="text-[11px] text-slate-500">{formatPercent(refuel.variancePercent)}</div>
                      ) : null}
                    </Td>
                    <Td className="tabular text-xs">{formatCurrency(refuel.totalAmount)}</Td>
                    <Td>
                      <Badge tone={STATUS_TONE[refuel.verificationStatus] ?? "gray"}>
                        {refuel.verificationStatus.replace("_", " ")}
                      </Badge>
                    </Td>
                    <Td>
                      {ctx.canWrite && refuel.verificationStatus !== "verified" ? (
                        <div className="flex items-center justify-end gap-1">
                          <form action={reviewRefuelAction}>
                            <input type="hidden" name="refuelId" value={refuel.id} />
                            <input type="hidden" name="decision" value="verified" />
                            <Button variant="ghost" type="submit" className="!px-1.5 !py-1 text-[11px] !text-emerald-700">
                              Verify
                            </Button>
                          </form>
                          <form action={reviewRefuelAction}>
                            <input type="hidden" name="refuelId" value={refuel.id} />
                            <input type="hidden" name="decision" value="rejected" />
                            <Button variant="ghost" type="submit" className="!px-1.5 !py-1 text-[11px] !text-red-600">
                              Reject
                            </Button>
                          </form>
                        </div>
                      ) : null}
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </Card>

        {ctx.canWrite ? (
          <Card title="Record refuelling" subtitle="Claimed litres must match the receipt">
            <form action={createRefuelAction} className="space-y-3">
              <Field label="Vehicle">
                <Select name="vehicleId" required defaultValue={params?.vehicle ?? ""}>
                  <option value="">Select a vehicle</option>
                  {vehicles.map((vehicle) => (
                    <option key={vehicle.id} value={vehicle.id}>
                      {vehicle.registrationNumber} · {vehicle.tankCapacityLitres ?? "?"} L tank
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Driver">
                <Select name="driverId" defaultValue="">
                  <option value="">Not recorded</option>
                  {drivers.map((driver) => (
                    <option key={driver.id} value={driver.id}>
                      {driver.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="When (IST)">
                <Input name="occurredAt" type="datetime-local" defaultValue={toDateTimeLocalInput()} />
              </Field>
              <Field label="Location / pump">
                <Input name="locationText" placeholder="HP pump, Bagodara bypass" />
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Claimed litres">
                  <Input name="claimedLitres" type="number" step="0.1" min="0.1" required placeholder="170" />
                </Field>
                <Field label="Price / litre (₹)">
                  <Input name="pricePerLitre" type="number" step="0.01" min="0" placeholder="92.50" />
                </Field>
              </div>
              <Field label="Odometer (km)">
                <Input name="odometerKm" type="number" step="0.1" min="0" placeholder="128450" />
              </Field>
              <Field label="Receipt link" hint="Photo or scan URL, stored as a reference.">
                <Input name="receiptUrl" placeholder="https://…" />
              </Field>
              <Field label="Note">
                <Input name="notes" placeholder="Paid by cash, driver reported…" />
              </Field>
              <Button type="submit" className="w-full">
                Save refuelling
              </Button>
              <p className="text-[11px] leading-relaxed text-slate-500">
                Verification compares this claim with the closest fuel readings in the 90 minutes after the
                event. Without readings the record stays &quot;pending&quot; rather than being guessed.
              </p>
            </form>
          </Card>
        ) : null}
      </div>
    </>
  );
}
