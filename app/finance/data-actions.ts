"use server";

/**
 * Server actions for the finance data screens.
 *
 * Each action validates its form, writes through the lib/finance services
 * (RLS enforced), then redirects back with a message. Money is typed in
 * rupees and stored as integer paise.
 */

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireWritable, type AppContext } from "@/lib/auth/context";
import { NotFoundError, UserFacingError } from "@/lib/services/errors";
import { createContact, searchContacts } from "@/lib/finance/contacts";
import { createTruck, getTruck } from "@/lib/finance/trucks";
import { createShipment, getShipment, updateShipment } from "@/lib/finance/shipments";
import { recordPayment, reverseTransaction } from "@/lib/finance/payments";
import { createExpense, deleteExpense, updateExpense, type ExpenseCategory } from "@/lib/finance/expenses";
import { createTranslator, getLanguageFromCookie } from "@/lib/finance/translations";
import { formatMoney } from "@/lib/finance/ui";
import { todayIso } from "@/lib/format";
import type { ContactRole } from "@/lib/finance/types";
import { messageFor, numField, optionalStr, redirectWith, str } from "@/lib/action-utils";

/** Sends the user back to `path`, with either the error or the success key. */
async function run(
  path: string,
  okKey: string,
  work: (ctx: AppContext) => Promise<void>,
  formatError?: (error: unknown) => string,
): Promise<never> {
  const cookieStore = await cookies();
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  try {
    await work(await requireWritable());
  } catch (error) {
    redirect(redirectWith(path, { error: formatError ? formatError(error) : messageFor(error, lang) }));
  }
  redirect(redirectWith(path, { ok: okKey }));
}

/**
 * Rupees typed in a form, returned as whole paise.
 * `emptyIsZero` lets an empty box save as zero: nothing on these forms is
 * mandatory, only a wrong number (letters, a minus sign) is refused.
 */
function rupeesToPaise(
  formData: FormData,
  name: string,
  label: string,
  emptyIsZero = false,
): number {
  const raw = str(formData, name);
  if (raw === "") {
    if (emptyIsZero) return 0;
    throw new UserFacingError(label);
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) {
    throw new UserFacingError(label);
  }
  return Math.round(value * 100);
}

/** An empty name still saves, so the row can be read and edited later. */
const NO_NAME = "No name";
const NO_NUMBER = "No number";

function contactRoles(formData: FormData): ContactRole[] {
  const role = str(formData, "role");
  if (role === "both") return ["dealer", "truck_owner"];
  if (role === "dealer") return ["dealer"];
  return ["truck_owner"];
}

/** The database report of an overpayment, with the three amounts in paise. */
const OVERPAYMENT =
  /Agreed: (\d+) paise\. Already recorded: (\d+) paise\. This payment: (\d+) paise/;

/** Payment errors in the chosen language, with money shown in rupees. */
function paymentErrorText(error: unknown, t: (key: string) => string, lang: "en" | "hi" | "gu"): string {
  if (error instanceof NotFoundError) return t("shipment missing");
  const message = error instanceof Error ? error.message : "";

  if (message.startsWith("A truck with this registration number already exists")) {
    return t("duplicate_truck");
  }
  if (message.startsWith("A shipment with this reference number already exists")) {
    return t("duplicate_reference");
  }
  if (message === "error_amount" || message.startsWith("Enter the amount in rupees")) {
    return t("payment amount invalid");
  }
  if (message.includes("cancelled shipment")) return t("payment cancelled");
  const localizedOverpayment = t("payment over limit");
  const overpaymentPrefix = localizedOverpayment.split("{amount}")[0];
  if (overpaymentPrefix && message.startsWith(overpaymentPrefix)) return message;

  const overpayment = OVERPAYMENT.exec(message);
  if (overpayment) {
    const amountPaise = Number(overpayment[3]);
    const duePaise = Number(overpayment[1]) - Number(overpayment[2]);
    return t("payment over limit")
      .replace("{amount}", formatMoney(amountPaise))
      .replace("{due}", formatMoney(duePaise));
  }

  return messageFor(error, lang);
}

/** Undo a wrong payment. The original row stays; a reversal row is added. */
export async function reversePaymentAction(formData: FormData) {
  const cookieStore = await cookies();
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  const { t } = createTranslator(lang);

  await run(
    "/finance/money",
    "payment reversed",
    async (ctx) => {
      const reason = str(formData, "reason");
      if (reason.length < 3) throw new UserFacingError(t("Enter a reason."));
      await reverseTransaction(ctx, str(formData, "transactionId"), { reason });
    },
    (error) => {
      const message = error instanceof Error ? error.message : "";
      if (error instanceof NotFoundError) return t("payment missing");
      if (message.includes("already been reversed")) return t("already reversed");
      if (message.includes("A reversal cannot be reversed")) return t("reversal_not_allowed");
      return messageFor(error, lang);
    },
  );
}

/** Keep the current screen and any unsaved shipment fields in place. */
export async function savePersonAction(formData: FormData): Promise<{ name: string } | { error: string }> {
  const lang = getLanguageFromCookie((await cookies()).get("app_language")?.value);
  try {
    const ctx = await requireWritable();
    const name = z.string().min(1).max(120).parse(str(formData, "name").trim());
    const phone = str(formData, "phone").trim();
    z.enum(["truck_owner", "dealer", "both"]).parse(str(formData, "role"));
    if (phone) z.string().min(10).parse(phone.replace(/\D/g, ""));
    const contact = await createContact(ctx, {
      name,
      phone,
      companyName: optionalStr(formData, "companyName") ?? null,
      roles: contactRoles(formData),
    });
    for (const page of ["shipments/new", "owners", "dealers", "people", "trucks"]) {
      revalidatePath("/finance/" + page);
    }
    return { name: contact.name };
  } catch (error) {
    return { error: messageFor(error, lang) };
  }
}

/** A truck with no owner chosen hangs on one shared "No name" owner. */
async function placeholderOwnerId(ctx: AppContext): Promise<string> {
  const existing = await searchContacts(ctx, { q: NO_NAME, role: "truck_owner", limit: 20 });
  const found = existing.find((contact) => contact.name === NO_NAME);
  if (found) return found.id;
  const created = await createContact(ctx, {
    name: NO_NAME,
    phone: "",
    companyName: null,
    roles: ["truck_owner"],
  });
  return created.id;
}

export async function addTruckAction(formData: FormData) {
  await run("/finance/trucks", "truck added", async (ctx) => {
    let ownerContactId = str(formData, "ownerContactId");
    if (!ownerContactId) ownerContactId = await placeholderOwnerId(ctx);
    await createTruck(ctx, {
      registrationNumber: str(formData, "registrationNumber") || NO_NUMBER,
      ownerContactId,
      vehicleType: optionalStr(formData, "vehicleType") ?? null,
    });
    revalidatePath("/finance/shipments/new");
    revalidatePath("/finance/owners");
    revalidatePath("/finance/trucks");
  });
}

/** The trip form fields, shared by New shipment and Edit trip. */
function shipmentFields(formData: FormData) {
  const returnRaw = str(formData, "returnLoad");
  return {
    dealerContactId: str(formData, "dealerContactId"),
    truckOwnerContactId: str(formData, "truckOwnerContactId"),
    truckId: str(formData, "truckId"),
    referenceNumber: optionalStr(formData, "referenceNumber") ?? null,
    goodsDescription: optionalStr(formData, "goodsDescription") ?? null,
    loadingLocation: optionalStr(formData, "loadingLocation") ?? null,
    deliveryLocation: optionalStr(formData, "deliveryLocation") ?? null,
    dieselPaise:
      str(formData, "diesel") === ""
        ? null
        : rupeesToPaise(formData, "diesel", "error_diesel_amount"),
    returnLoad:
      returnRaw === "empty" ? ("empty" as const) : returnRaw === "booked" ? ("booked" as const) : null,
    dealerFreightPaise: rupeesToPaise(formData, "dealerFreight", "error_dealer_freight", true),
    truckOwnerFreightPaise: rupeesToPaise(
      formData,
      "truckOwnerFreight",
      "error_owner_freight",
      true,
    ),
  };
}

export async function createShipmentAction(formData: FormData) {
  await run("/finance/shipments", "shipment created", async (ctx) => {
    const fields = shipmentFields(formData);

    // A truck belongs to one owner. A shipment cannot carry a truck from another owner.
    const truck = await getTruck(ctx, fields.truckId);
    if (truck.ownerContactId !== fields.truckOwnerContactId) {
      throw new UserFacingError("truck_wrong_owner");
    }

    await createShipment(ctx, fields);
  });
}

export async function updateShipmentAction(formData: FormData) {
  const idCheck = z.string().uuid().safeParse(str(formData, "shipmentId"));
  if (!idCheck.success) {
    const cookieStore = await cookies();
    const { t } = createTranslator(getLanguageFromCookie(cookieStore.get("app_language")?.value));
    redirect(redirectWith("/finance/shipments", { error: t("trip_missing") }));
  }
  const shipmentId = idCheck.data;
  const path = `/finance/shipments/${shipmentId}`;

  await run(path, "shipment updated", async (ctx) => {
    const fields = shipmentFields(formData);
    const truck = await getTruck(ctx, fields.truckId);
    if (truck.ownerContactId !== fields.truckOwnerContactId) {
      throw new UserFacingError("truck_wrong_owner");
    }
    const statusRaw = str(formData, "status");
    const status = ["draft", "in_transit", "delivered", "completed", "cancelled"].includes(statusRaw)
      ? (statusRaw as "draft" | "in_transit" | "delivered" | "completed" | "cancelled")
      : undefined;
    await updateShipment(ctx, shipmentId, { ...fields, ...(status ? { status } : {}) });
    revalidatePath("/finance/shipments");
    revalidatePath(`/finance/shipments/${shipmentId}`);
    revalidatePath("/finance");
  });
}

export async function recordPaymentAction(formData: FormData) {
  const cookieStore = await cookies();
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  const { t } = createTranslator(lang);

  await run(
    "/finance/money",
    "payment recorded",
    async (ctx) => {
      const direction = str(formData, "direction") === "money_out" ? "money_out" : "money_in";
      // Nothing on this form is mandatory. A blank trip, date or amount is
      // saved as it is: no trip, today, and zero rupees.
      const shipmentId = str(formData, "shipmentId") || null;
      const amountPaise = rupeesToPaise(formData, "amount", "error_amount", true);

      // Check the balance here so the message can name rupees in the user's
      // language. The database still holds the final guard for a race. Only a
      // chosen trip has a balance to check.
      if (shipmentId) {
        const shipment = await getShipment(ctx, shipmentId);
        if (shipment.status === "cancelled") {
          throw new UserFacingError(t("payment cancelled"));
        }
        const duePaise =
          direction === "money_in"
            ? shipment.balance.dealerOutstandingPaise
            : shipment.balance.truckOwnerOutstandingPaise;
        if (amountPaise > duePaise) {
          throw new UserFacingError(
            t("payment over limit")
              .replace("{amount}", formatMoney(amountPaise))
              .replace("{due}", formatMoney(duePaise)),
          );
        }
      }

      await recordPayment(ctx, {
        shipmentId,
        direction,
        amountPaise,
        paymentDate: optionalStr(formData, "paymentDate"),
        paymentMethod: optionalStr(formData, "paymentMethod") ?? null,
        notes: optionalStr(formData, "notes") ?? null,
        // Same rendered form submitted twice gives one payment, not two.
        idempotencyKey: str(formData, "idempotencyKey") || randomUUID(),
      });
    },
    (error) => paymentErrorText(error, t, lang),
  );
}

const EXPENSE_CATEGORY_VALUES = ["running", "driver", "maintenance", "toll", "office", "other"];

function expenseCategory(formData: FormData): ExpenseCategory {
  const value = str(formData, "category");
  return (EXPENSE_CATEGORY_VALUES.includes(value) ? value : "other") as ExpenseCategory;
}

function expenseDate(formData: FormData): string {
  const value = str(formData, "spentOn");
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : todayIso();
}

/** Adds a new expense, or saves an existing one when the form carries an id. */
export async function saveExpenseAction(formData: FormData) {
  const id = optionalStr(formData, "id");
  await run("/finance/expenses", id ? "expense updated" : "expense added", async (ctx) => {
    const input = {
      category: expenseCategory(formData),
      amountPaise: rupeesToPaise(formData, "amount", "error_amount", true),
      spentOn: expenseDate(formData),
      paidTo: optionalStr(formData, "paidTo") ?? null,
      notes: optionalStr(formData, "notes") ?? null,
    };
    if (id) await updateExpense(ctx, id, input);
    else await createExpense(ctx, input);
    revalidatePath("/finance/expenses");
    revalidatePath("/finance");
  });
}

export async function deleteExpenseAction(formData: FormData) {
  const id = str(formData, "id");
  await run("/finance/expenses", "expense deleted", async (ctx) => {
    await deleteExpense(ctx, id);
    revalidatePath("/finance/expenses");
    revalidatePath("/finance");
  });
}
