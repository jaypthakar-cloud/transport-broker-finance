/**
 * Server-side input validation for the finance API and services.
 * The browser may validate too, but these checks are the ones that count.
 */
import { z } from "zod";

const text = (max = 200) => z.string().trim().min(1).max(max);
const optionalText = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((value) => (value === "" ? null : value));

export const contactRoleSchema = z.enum(["dealer", "truck_owner"]);

export const contactInputSchema = z.object({
  // Nothing on this form is mandatory. The action supplies "No name" when
  // the name is blank; the phone may be blank.
  name: z.string().trim().max(160),
  phone: z.string().trim().max(20),
  companyName: optionalText(160),
  address: optionalText(500),
  roles: z.array(contactRoleSchema).min(1, "Select at least one role."),
  notes: optionalText(1000),
});

export const contactUpdateSchema = contactInputSchema.partial({ roles: true });

export const truckInputSchema = z.object({
  registrationNumber: text(24),
  ownerContactId: z.string().uuid(),
  vehicleType: optionalText(80),
  notes: optionalText(1000),
});

export const truckUpdateSchema = truckInputSchema.partial();

const percent = z.number().min(0).max(100);

export const shipmentInputSchema = z
  .object({
    dealerContactId: z.string().uuid(),
    truckOwnerContactId: z.string().uuid(),
    truckId: z.string().uuid(),
    referenceNumber: optionalText(60),
    goodsDescription: optionalText(500),
    loadingLocation: optionalText(200),
    deliveryLocation: optionalText(200),
    dieselPaise: z.number().int().nonnegative().optional().nullable(),
    returnLoad: z.enum(["empty", "booked"]).optional().nullable(),
    dealerFreightPaise: z.number().int().nonnegative(),
    truckOwnerFreightPaise: z.number().int().nonnegative(),
    dealerInitialPercent: percent.optional(),
    dealerRemainingPercent: percent.optional(),
    truckOwnerInitialPercent: percent.optional(),
    truckOwnerRemainingPercent: percent.optional(),
    status: z.enum(["draft", "in_transit", "delivered", "completed", "cancelled"]).optional(),
    shipmentDate: z.string().date().optional(),
    deliveryDate: z.string().date().optional().nullable(),
    notes: optionalText(2000),
  })
  .superRefine((value, ctx) => {
    const dealers = [value.dealerInitialPercent, value.dealerRemainingPercent].filter(
      (v): v is number => v !== undefined,
    );
    if (dealers.length === 2 && Math.abs(dealers[0] + dealers[1] - 100) > 0.001) {
      ctx.addIssue({ code: "custom", message: "Dealer payment percentages must add up to 100." });
    }
    const owners = [value.truckOwnerInitialPercent, value.truckOwnerRemainingPercent].filter(
      (v): v is number => v !== undefined,
    );
    if (owners.length === 2 && Math.abs(owners[0] + owners[1] - 100) > 0.001) {
      ctx.addIssue({ code: "custom", message: "Truck owner payment percentages must add up to 100." });
    }
  });

const nullableText = (max = 2000) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => (value === "" ? null : value));

/**
 * Editable fields of an existing shipment. Percentages are NOT editable: the
 * milestone schedule was created from them, and changing the schedule is a
 * separate, explicit action. The database blocks an amount below money moved.
 */
export const shipmentUpdateSchema = z
  .object({
    status: z.enum(["draft", "in_transit", "delivered", "completed", "cancelled"]).optional(),
    dealerContactId: z.string().uuid().optional(),
    truckOwnerContactId: z.string().uuid().optional(),
    truckId: z.string().uuid().optional(),
    referenceNumber: nullableText(60),
    shipmentDate: z.string().date().optional(),
    goodsDescription: nullableText(500),
    loadingLocation: nullableText(200),
    deliveryLocation: nullableText(200),
    dieselPaise: z.number().int().nonnegative().nullable().optional(),
    returnLoad: z.enum(["empty", "booked"]).nullable().optional(),
    deliveryDate: z.string().date().nullable().optional(),
    notes: nullableText(2000),
    dealerFreightPaise: z.number().int().nonnegative().optional(),
    truckOwnerFreightPaise: z.number().int().nonnegative().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update." });

export const paymentInputSchema = z.object({
  // A payment is saved with anything empty: no trip, no contact, no date and
  // no amount. A blank amount arrives as 0; a blank date becomes today.
  shipmentId: z
    .string()
    .uuid()
    .optional()
    .nullable()
    .transform((value) => value ?? null),
  direction: z.enum(["money_in", "money_out"]),
  amountPaise: z.number().int().nonnegative().default(0),
  paymentDate: z.string().date().optional().nullable(),
  paymentMethod: optionalText(40),
  referenceNumber: optionalText(80),
  notes: optionalText(1000),
  idempotencyKey: text(100),
  kind: z.enum(["payment", "adjustment"]).optional(),
});

export const reversalInputSchema = z.object({
  reason: text(500),
});

export const milestoneUpdateSchema = z
  .object({
    name: text(120).optional(),
    status: z.enum(["pending", "due", "completed", "cancelled"]).optional(),
    dueDate: z.string().date().optional().nullable(),
    amountPaise: z.number().int().nonnegative().optional(),
    notes: optionalText(1000),
  })
  .refine((value) => Object.keys(value).length > 0, { message: "Nothing to update." });

export const shipmentStatusSchema = z.enum([
  "draft",
  "in_transit",
  "delivered",
  "completed",
  "cancelled",
]);

export const brokerInputSchema = z.object({
  ownerName: text(160),
  phone: text(20),
  email: z.string().email().optional().nullable().or(z.literal("")),
  preferredLanguage: z.enum(["en", "hi", "gu"]).optional(),
});

/** Resolve a pair of optional percentages into a valid pair (default 90 / 10). */
export function resolvePercentPair(
  initial: number | undefined,
  remaining: number | undefined,
  label: string,
): { initialPercent: number; remainingPercent: number } {
  if (initial === undefined && remaining === undefined) {
    return { initialPercent: 90, remainingPercent: 10 };
  }
  if (initial === undefined) {
    return { initialPercent: Number((100 - (remaining as number)).toFixed(2)), remainingPercent: remaining as number };
  }
  if (remaining === undefined) {
    return { initialPercent: initial, remainingPercent: Number((100 - initial).toFixed(2)) };
  }
  if (Math.abs(initial + remaining - 100) > 0.001) {
    throw new Error(`${label} payment percentages must add up to 100.`);
  }
  return { initialPercent: initial, remainingPercent: remaining };
}
