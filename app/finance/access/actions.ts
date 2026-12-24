"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireContext } from "@/lib/auth/context";
import { addStaff, removeStaff } from "@/lib/services/organization";
import { createTranslator, getLanguageFromCookie } from "@/lib/finance/translations";
import { messageFor, str } from "@/lib/action-utils";

export async function addStaffAction(formData: FormData): Promise<never> {
  const ctx = await requireContext();
  const cookieStore = await cookies();
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  const { t } = createTranslator(lang);
  try {
    await addStaff(ctx, {
      fullName: str(formData, "fullName"),
      email: str(formData, "email"),
      password: str(formData, "password"),
    });
  } catch (error) {
    redirect(`/finance/access?error=${encodeURIComponent(messageFor(error, lang))}`);
  }
  revalidatePath("/finance/access");
  redirect("/finance/access?ok=staff_added");
}

export async function removeStaffAction(formData: FormData): Promise<never> {
  const ctx = await requireContext();
  const cookieStore = await cookies();
  const lang = getLanguageFromCookie(cookieStore.get("app_language")?.value);
  try {
    await removeStaff(ctx, str(formData, "userId"));
  } catch (error) {
    redirect(`/finance/access?error=${encodeURIComponent(messageFor(error, lang))}`);
  }
  revalidatePath("/finance/access");
  redirect("/finance/access?ok=staff_removed");
}
