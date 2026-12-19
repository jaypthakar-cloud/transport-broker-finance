/** Validation schemas shared by server actions and API routes. */

import { z } from "zod";

export const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address");
export const passwordSchema = z.string().min(8, "Password must be at least 8 characters");

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your name"),
  organizationName: z.string().trim().min(2, "Enter your company name"),
  email: emailSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password"),
});
