"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { auth, AuthError, recordFailedSignIn } from "@/lib/auth/provider";
import { loginSchema, registerSchema } from "@/lib/validation";
import { messageFor } from "@/lib/action-utils";
import { recordAppError } from "@/lib/admin/errors";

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
    await recordFailedSignIn(field(formData, "email"));
    redirect("/login?error=invalid");
  }

  const provider = await auth();
  try {
    await provider.signIn(parsed.data);
  } catch (error) {
    const locked = error instanceof AuthError && /Too many wrong passwords/i.test(error.message);
    redirect(`/login?error=${locked ? "locked" : "invalid"}`);
  }

  // The finance pages are dynamic and read the new cookie on the next request.
  redirect("/finance");
}

export type RegisterErrorCode =
  | "register_error_name"
  | "register_error_company"
  | "register_error_email"
  | "register_error_password"
  | "register_error_duplicate"
  | "register_error_generic";

export interface RegisterState {
  error: RegisterErrorCode | null;
}

/** Map a validation issue to a plain error word key and a safe log reason. */
function validationFailure(fieldName: unknown): { code: RegisterErrorCode; reason: string } {
  if (fieldName === "fullName") return { code: "register_error_name", reason: "invalid name" };
  if (fieldName === "organizationName") {
    return { code: "register_error_company", reason: "invalid company name" };
  }
  if (fieldName === "email") return { code: "register_error_email", reason: "invalid email" };
  if (fieldName === "password") return { code: "register_error_password", reason: "short password" };
  return { code: "register_error_generic", reason: "invalid details" };
}

function isDuplicateEmail(error: unknown, message: string): boolean {
  if (!(error instanceof AuthError)) return false;
  return /already exists|already registered|user already/i.test(message);
}

/** Log a safe reason. A logging failure must never break sign-up. */
async function logSignUpFailure(reason: string): Promise<void> {
  try {
    await recordAppError("/register", `sign-up failed: ${reason}`);
  } catch {
    // Ignore logging errors so the user still gets the form message.
  }
}

export async function registerAction(
  _previous: RegisterState,
  formData: FormData,
): Promise<RegisterState> {
  // Clean the input on the server: trim spaces, lowercase the email.
  const cleaned = {
    fullName: field(formData, "fullName").trim(),
    organizationName: field(formData, "organizationName").trim(),
    email: field(formData, "email").trim().toLowerCase(),
    password: field(formData, "password"),
  };

  const parsed = registerSchema.safeParse(cleaned);
  if (!parsed.success) {
    const failure = validationFailure(parsed.error.issues[0]?.path[0]);
    // Log only a fixed reason. No names, emails or phone numbers.
    await logSignUpFailure(failure.reason);
    return { error: failure.code };
  }

  const input = {
    ...parsed.data,
    fullName: parsed.data.fullName.trim(),
    organizationName: parsed.data.organizationName.trim(),
    email: parsed.data.email.trim().toLowerCase(),
  };

  try {
    const provider = await auth();
    await provider.signUp(input);
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    const duplicate = isDuplicateEmail(error, message);
    await logSignUpFailure(duplicate ? "email already exists" : "server error");
    return { error: duplicate ? "register_error_duplicate" : "register_error_generic" };
  }

  revalidatePath("/", "layout");
  redirect("/finance");
}

export async function logoutAction() {
  const provider = await auth();
  await provider.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}
