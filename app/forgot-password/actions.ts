"use server";

import { redirect } from "next/navigation";
import { requestPasswordReset, resetPasswordWithCode } from "@/lib/auth/reset";

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value.trim() : "";
}

/** Step 1: ask for a code. The page never says whether the email exists. */
export async function requestResetAction(formData: FormData) {
  const email = field(formData, "email");
  if (!email.includes("@")) {
    redirect(`/forgot-password?error=email`);
  }

  let mailed = false;
  try {
    const result = await requestPasswordReset(email);
    mailed = result.mailed;
  } catch (error) {
    console.error("[forgot-password] send failed", error instanceof Error ? error.message : "");
  }

  redirect(
    `/forgot-password?step=code&email=${encodeURIComponent(email)}&mailed=${mailed ? "1" : "0"}`,
  );
}

/** Step 2: the code and the new password. */
export async function resetPasswordAction(formData: FormData) {
  const email = field(formData, "email");
  const code = field(formData, "code");
  const password = field(formData, "password");
  const language = field(formData, "lang") || "en";

  const outcome = await resetPasswordWithCode(email, code, password);
  if (outcome === "ok") {
    redirect(`/login?reset=1&lang=${language}`);
  }

  redirect(
    `/forgot-password?step=code&email=${encodeURIComponent(email)}&error=${outcome}&lang=${language}`,
  );
}
