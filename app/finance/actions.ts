"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireWritable } from "@/lib/auth/context";
import { registerBroker } from "@/lib/finance/brokers";
import { getOrganization, updateOrganization } from "@/lib/services/organization";
import { createTranslator, getLanguageFromCookie } from "@/lib/finance/translations";
import { messageFor } from "@/lib/action-utils";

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
  const cookieStore = await cookies();
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  const { t } = createTranslator(lang);
  const businessName = field(formData, "businessName").trim();
  const ownerName = field(formData, "ownerName").trim();
  const phoneRaw = field(formData, "phone").trim();

  if (businessName.length < 2) {
    redirect(`/finance/start?error=${encodeURIComponent(t("setup_error_business_name"))}`);
  }
  if (businessName.length > 120) {
    redirect(`/finance/start?error=${encodeURIComponent(t("setup_error_business_long"))}`);
  }
  if (ownerName.length < 2) {
    redirect(`/finance/start?error=${encodeURIComponent(t("setup_error_owner_name"))}`);
  }
  if (ownerName.length > 160) {
    redirect(`/finance/start?error=${encodeURIComponent(t("setup_error_owner_long"))}`);
  }
  if (phoneRaw.length < 1) {
    redirect(`/finance/start?error=${encodeURIComponent(t("setup_error_phone_required"))}`);
  }

  const phone = phoneDigits(phoneRaw);
  if (!/^[6-9]\d{9}$/.test(phone)) {
    redirect(`/finance/start?error=${encodeURIComponent(t("setup_error_phone_invalid"))}`);
  }

  const ctx = await requireWritable();
  let error: string | null = null;

  try {
    const organization = await getOrganization(ctx);
    const nextName = businessName;

    if (organization.name !== nextName) {
      if (ctx.role !== "owner") {
        throw new Error("owner_business_only");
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

    await registerBroker(ctx, { ownerName, phone });
  } catch (caught) {
    error = messageFor(caught, lang);
  }

  if (error) {
    redirect(`/finance/start?error=${encodeURIComponent(error)}`);
  }

  revalidatePath("/finance");
  revalidatePath("/finance/start");
  redirect(`/finance?ok=${encodeURIComponent("Your business is ready.")}`);
}
