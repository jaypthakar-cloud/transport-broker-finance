"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWritable } from "@/lib/auth/context";
import { registerBroker } from "@/lib/finance/brokers";
import { getOrganization, updateOrganization } from "@/lib/services/organization";
import { messageFor } from "@/lib/action-utils";

const setupSchema = z.object({
  businessName: z
    .string()
    .trim()
    .min(2, "Enter the business name.")
    .max(120, "Business name is too long."),
  ownerName: z.string().trim().min(2, "Enter the owner's name.").max(160, "Name is too long."),
  phone: z.string().trim().min(1, "Enter the phone number."),
});

/** Keep the last 10 digits so "+91 98765 43210" and "9876543210" both work. */
function phoneDigits(value: string): string {
  const digits = value.replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

/**
 * One-time business setup: business name, owner name and phone.
 *
 * The business name lives on the organisation, the rest on the finance
 * profile. Both are existing backend features; no schema or rule is changed.
 */
export async function saveBusinessAction(formData: FormData) {
  const parsed = setupSchema.safeParse({
    businessName: field(formData, "businessName"),
    ownerName: field(formData, "ownerName"),
    phone: field(formData, "phone"),
  });

  if (!parsed.success) {
    const message = parsed.error.issues[0]?.message ?? "Check the details.";
    redirect(`/finance/start?error=${encodeURIComponent(message)}`);
  }

  const phone = phoneDigits(parsed.data.phone);
  if (!/^[6-9]\d{9}$/.test(phone)) {
    redirect(
      `/finance/start?error=${encodeURIComponent("Enter a 10 digit mobile number.")}`,
    );
  }

  const ctx = await requireWritable();
  let error: string | null = null;

  try {
    const organization = await getOrganization(ctx);
    const nextName = parsed.data.businessName;

    if (organization.name !== nextName) {
      if (ctx.role !== "owner") {
        throw new Error("Only the owner can change the business name.");
      }
      // The existing service replaces every column, so pass the current values
      // back unchanged. This screen must not erase GSTIN, city or state.
      await updateOrganization(ctx, {
        name: nextName,
        legalName: organization.legalName ?? undefined,
        gstin: organization.gstin ?? undefined,
        city: organization.city ?? undefined,
        state: organization.state ?? undefined,
        contactPhone: organization.contactPhone ?? undefined,
      });
    }

    await registerBroker(ctx, { ownerName: parsed.data.ownerName, phone });
  } catch (caught) {
    error = messageFor(caught);
  }

  if (error) {
    redirect(`/finance/start?error=${encodeURIComponent(error)}`);
  }

  revalidatePath("/finance");
  revalidatePath("/finance/start");
  redirect("/finance?ok=Your business is ready.");
}
