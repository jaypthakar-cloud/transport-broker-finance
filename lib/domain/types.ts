/**
 * Pure domain types shared by the calculation engine, the database layer and
 * the UI. No React, no database client, no HTTP — the intelligence engine must
 * stay testable and portable.
 */

export type DataSource = "manual" | "simulated" | "gps_device" | "fuel_sensor" | "ecu";
export type ReadingQuality = "good" | "estimated" | "suspect" | "invalid";
export type ConsumptionQuality = "verified" | "estimated" | "insufficient";
export type AnomalySeverity = "low" | "medium" | "high" | "critical";
export type PeriodType = "trip" | "day" | "week" | "month";

/** Human-readable labels; a simulated value must never look like a sensor value. */
export const DATA_SOURCE_LABELS: Record<DataSource, string> = {
  manual: "Manual entry",
  simulated: "Simulated",
  gps_device: "GPS device",
  fuel_sensor: "Fuel sensor",
  ecu: "ECU / CAN",
};

export const QUALITY_LABELS: Record<ConsumptionQuality, string> = {
  verified: "Verified",
  estimated: "Estimated",
  insufficient: "Insufficient data",
};
