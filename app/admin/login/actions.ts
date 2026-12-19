"use server";

/**
 * Owner console sign-in actions.
 *
 * Passwords are only checked and hashed here. They are never logged, echoed in
 * a URL, or returned to the browser.
 */

import { redirect } from "next/navigation";
import {
  adminPasswordExists,
  adminSignIn,
  clearAdminCookie,
  createAdminPassword,
  isPlatformAdminEmail,
  writeAdminCookie,
} from "@/lib/admin/auth";
import { str } from "@/lib/action-utils";

function back(message: string): never {
  redirect(`/admin/login?error=${encodeURIComponent(message)}`);
}

function rawField(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

export async function setupAdminAction(formData: FormData): Promise<void> {
  const email = str(formData, "email").toLowerCase();
  const password = rawField(formData, "password");
  const repeat = rawField(formData, "repeat");

  if (!isPlatformAdminEmail(email)) back("That email is not the owner email.");
  if (password.length < 10) back("Use at least 10 characters for the password.");
  if (password !== repeat) back("The two passwords are not the same.");
  if (await adminPasswordExists()) back("An admin password already exists. Sign in instead.");

  try {
    await createAdminPassword(email, password);
  } catch (error) {
    back(error instanceof Error ? error.message : "Could not save the password. Try again.");
  }

  await writeAdminCookie(email);
  redirect("/admin");
}

export async function signInAdminAction(formData: FormData): Promise<void> {
  const email = str(formData, "email").toLowerCase();
  const password = rawField(formData, "password");

  if (!email || !password) back("Type your email and password.");
  const result = await adminSignIn(email, password);
  if (!result.ok) back(result.error ?? "Wrong email or password");

  await writeAdminCookie(email);
  redirect("/admin");
}

export async function signOutAdminAction(): Promise<void> {
  await clearAdminCookie();
  redirect("/admin/login");
}
