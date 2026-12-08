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

const optionalText = z
  .string()
  .trim()
  .max(200)
  .optional()
  .transform((v) => (v === "" ? undefined : v));

export const vehicleSchema = z.object({
  registrationNumber: z
    .string()
    .trim()
    .min(4, "Registration number is required")
    .max(20)
    .transform((v) => v.toUpperCase()),
  manufacturer: optionalText,
  model: optionalText,
  manufacturingYear: z.coerce
    .number()
    .int()
    .min(1980, "Year looks too old")
    .max(new Date().getFullYear() + 1, "Year is in the future")
    .optional()
    .or(z.literal("").transform(() => undefined)),
  category: z.enum(["lcv", "mcv", "hcv", "trailer", "tanker", "tipper", "other"]).default("hcv"),
  fuelType: z.enum(["diesel", "petrol", "cng", "lpg", "electric", "other"]).default("diesel"),
  tankCapacityLitres: z.coerce
    .number()
    .positive("Tank capacity must be greater than zero")
    .max(2000, "Tank capacity looks unrealistic"),
  expectedMileageKmpl: z.coerce
    .number()
    .positive("Mileage must be greater than zero")
    .max(30, "Mileage looks unrealistic"),
  assignedDriverId: z
    .string()
    .uuid()
    .optional()
    .or(z.literal("").transform(() => undefined)),
  notes: optionalText,
});

export const driverSchema = z.object({
  name: z.string().trim().min(2, "Enter the driver's name"),
  contactNumber: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s]{7,15}$/, "Enter a valid contact number"),
  licenseNumber: optionalText,
  notes: optionalText,
});

export const fuelReadingSchema = z
  .object({
    vehicleId: z.string().uuid(),
    recordedAt: z.coerce.date(),
    fuelLitres: z.coerce.number().min(0, "Fuel cannot be negative").optional(),
    tankPercentage: z.coerce.number().min(0).max(100).optional(),
    source: z.enum(["manual", "simulated", "fuel_sensor"]).default("manual"),
    quality: z.enum(["good", "estimated", "suspect"]).default("good"),
    notes: optionalText,
  })
  .refine((v) => v.fuelLitres !== undefined || v.tankPercentage !== undefined, {
    message: "Enter fuel in litres or as a percentage of the tank",
    path: ["fuelLitres"],
  });

export const refuelSchema = z.object({
  vehicleId: z.string().uuid(),
  driverId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
  occurredAt: z.coerce.date(),
  locationText: optionalText,
  claimedLitres: z.coerce.number().positive("Enter the litres billed"),
  pricePerLitres: z.coerce.number().min(0).max(500).optional(),
  pricePerLitre: z.coerce.number().min(0).max(500).optional(),
  odometerKm: z.coerce.number().min(0).optional(),
  receiptUrl: optionalText,
  notes: optionalText,
});

export const tripSchema = z
  .object({
    vehicleId: z.string().uuid(),
    driverId: z.string().uuid().optional().or(z.literal("").transform(() => undefined)),
    startedAt: z.coerce.date(),
    endedAt: z.coerce.date(),
    distanceKm: z.coerce.number().min(0).max(5000),
    startLocation: optionalText,
    endLocation: optionalText,
    source: z.enum(["manual", "simulated"]).default("manual"),
  })
  .refine((v) => v.endedAt >= v.startedAt, {
    message: "The trip cannot end before it starts",
    path: ["endedAt"],
  });

export const gpsIngestSchema = z.object({
  deviceExternalId: z.string().min(1),
  provider: z.string().min(1).default("manual"),
  readings: z
    .array(
      z.object({
        recordedAt: z.string().datetime(),
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        speedKmh: z.number().min(0).max(200).optional(),
        heading: z.number().min(0).max(360).optional(),
        odometerKm: z.number().min(0).optional(),
        accuracyM: z.number().min(0).optional(),
      }),
    )
    .min(1)
    .max(500),
});

export const fuelIngestSchema = z.object({
  sensorExternalId: z.string().min(1),
  readings: z
    .array(
      z.object({
        recordedAt: z.string().datetime(),
        fuelLitres: z.number().min(0).optional(),
        tankPercentage: z.number().min(0).max(100).optional(),
        temperatureC: z.number().optional(),
        quality: z.enum(["good", "estimated", "suspect", "invalid"]).default("good"),
      }),
    )
    .min(1)
    .max(500),
});
