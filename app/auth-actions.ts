"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth, AuthError } from "@/lib/auth/provider";
import { loginSchema, registerSchema } from "@/lib/validation";
import { messageFor } from "@/lib/action-utils";

function field(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

export async function loginAction(formData: FormData) {
  const parsed = loginSchema.safeParse({
    email: field(formData, "email"),
    password: field(formData, "password"),
  });

  if (!parsed.success) {
    redirect(`/login?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Check your details")}`);
  }

  const provider = await auth();
  try {
    await provider.signIn(parsed.data);
  } catch (error) {
    const message = error instanceof AuthError ? error.message : messageFor(error);
    redirect(`/login?error=${encodeURIComponent(message)}`);
  }

  revalidatePath("/", "layout");
  redirect("/overview");
}

export async function registerAction(formData: FormData) {
  const parsed = registerSchema.safeParse({
    fullName: field(formData, "fullName"),
    organizationName: field(formData, "organizationName"),
    email: field(formData, "email"),
    password: field(formData, "password"),
  });

  if (!parsed.success) {
    redirect(
      `/register?error=${encodeURIComponent(parsed.error.issues[0]?.message ?? "Check your details")}`,
    );
  }

  const provider = await auth();
  try {
    await provider.signUp(parsed.data);
  } catch (error) {
    const message = error instanceof AuthError ? error.message : messageFor(error);
    redirect(`/register?error=${encodeURIComponent(message)}`);
  }

  revalidatePath("/", "layout");
  redirect("/overview");
}

export async function logoutAction() {
  const provider = await auth();
  await provider.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}
