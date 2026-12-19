"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { changeAdminPassword, requireAdmin } from "@/lib/admin/auth";
import { PLAN_NAMES, addNote, updateCompanyPlan, type PlanName } from "@/lib/admin/console";
import { setPasswordForCompany } from "@/lib/auth/reset";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Saves one private note for a company. Brokers never see this table. */
export async function saveNoteAction(formData: FormData): Promise<void> {
  await requireAdmin();

  const companyId = String(formData.get("companyId") ?? "").trim();
  const note = String(formData.get("note") ?? "");

  if (!UUID_RE.test(companyId)) redirect("/admin");

  try {
    await addNote(companyId, note);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save the note.";
    redirect(`/admin/brokers/${companyId}?error=${encodeURIComponent(message)}`);
  }

  revalidatePath("/admin");
  revalidatePath(`/admin/brokers/${companyId}`);
  redirect(`/admin/brokers/${companyId}?saved=1`);
}

/** Changes the owner's own console password. The old password is checked. */
export async function changeAdminPasswordAction(formData: FormData): Promise<void> {
  const admin = await requireAdmin();

  const oldPassword = String(formData.get("current") ?? "");
  const newPassword = String(formData.get("next") ?? "");

  if (!oldPassword || !newPassword) {
    redirect("/admin/password?error=Type%20the%20old%20and%20the%20new%20password.");
  }

  try {
    await changeAdminPassword(admin.email, oldPassword, newPassword);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not change the password.";
    redirect(`/admin/password?error=${encodeURIComponent(message)}`);
  }

  redirect("/admin/password?saved=1");
}

/** Saves the manual plan word and paid-until date for one company. */
export async function savePlanAction(formData: FormData): Promise<void> {
  await requireAdmin();

  const companyId = String(formData.get("companyId") ?? "").trim();
  const planRaw = String(formData.get("plan") ?? "Trial");
  const paidUntilRaw = String(formData.get("paidUntil") ?? "").trim();

  if (!UUID_RE.test(companyId)) redirect("/admin");

  const plan: PlanName = PLAN_NAMES.includes(planRaw as PlanName)
    ? (planRaw as PlanName)
    : "Trial";

  try {
    await updateCompanyPlan(companyId, plan, paidUntilRaw || null);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save the plan.";
    redirect(`/admin/brokers/${companyId}?planError=${encodeURIComponent(message)}`);
  }

  revalidatePath("/admin");
  revalidatePath(`/admin/brokers/${companyId}`);
  redirect(`/admin/brokers/${companyId}?planSaved=1`);
}

/**
 * Gives one broker a new password. The owner then tells the broker on the
 * phone. Every old session of that broker ends.
 */
export async function setBrokerPasswordAction(formData: FormData): Promise<void> {
  await requireAdmin();

  const companyId = String(formData.get("companyId") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!UUID_RE.test(companyId)) redirect("/admin");

  try {
    await setPasswordForCompany(companyId, password);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not set the password.";
    redirect(`/admin/brokers/${companyId}?passwordError=${encodeURIComponent(message)}`);
  }

  redirect(`/admin/brokers/${companyId}?passwordSaved=1`);
}
