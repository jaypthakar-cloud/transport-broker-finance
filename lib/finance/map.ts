/** Pure row → API object mapping for the finance tables. */

import { dateOnly, dateOnlyRequired, iso, num, str } from "@/lib/db/map";
import type { Row } from "@/lib/db/connection";
import type {
  Broker,
  Contact,
  ContactRole,
  OutstandingRow,
  PaymentMilestone,
  ReturnLoad,
  Shipment,
  ShipmentBalance,
  ShipmentStatus,
  Transaction,
  Truck,
} from "./types";

function decimals(value: unknown): number {
  return num(value) ?? 0;
}

/** Postgres array columns arrive as arrays from `pg` and as literals from some drivers. */
function parsePgArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value !== "string" || value.trim() === "") return [];
  return value
    .replace(/^\{|\}$/g, "")
    .split(",")
    .map((item) => item.trim().replace(/^"|"$/g, ""))
    .filter((item) => item.length > 0);
}

export function mapBroker(row: Row): Broker {
  return {
    id: String(row.id),
    businessName: String(row.business_name ?? ""),
    ownerName: String(row.owner_name),
    phone: String(row.phone),
    email: (row.email as string | null) ?? null,
    preferredLanguage: str(row.preferred_language, "en"),
    createdAt: iso(row.created_at) ?? new Date(0).toISOString(),
  };
}

export function mapContact(row: Row): Contact {
  return {
    id: String(row.id),
    brokerId: String(row.broker_id),
    name: String(row.name),
    phone: String(row.phone),
    phoneNormalized: (row.phone_normalized as string | null) ?? null,
    companyName: (row.company_name as string | null) ?? null,
    address: (row.address as string | null) ?? null,
    roles: parsePgArray(row.roles) as ContactRole[],
    notes: (row.notes as string | null) ?? null,
    createdAt: iso(row.created_at) ?? new Date(0).toISOString(),
    updatedAt: iso(row.updated_at) ?? new Date(0).toISOString(),
  };
}

export function mapTruck(row: Row): Truck {
  return {
    id: String(row.id),
    brokerId: String(row.broker_id),
    registrationNumber: String(row.registration_number),
    registrationNormalized: (row.registration_normalized as string | null) ?? null,
    vehicleType: (row.vehicle_type as string | null) ?? null,
    ownerContactId: String(row.owner_contact_id),
    ownerName: (row.owner_name as string | null) ?? null,
    ownerPhone: (row.owner_phone as string | null) ?? null,
    notes: (row.notes as string | null) ?? null,
    createdAt: iso(row.created_at) ?? new Date(0).toISOString(),
  };
}

export function mapShipment(row: Row): Shipment {
  return {
    id: String(row.id),
    brokerId: String(row.broker_id),
    referenceNumber: String(row.reference_number),
    dealerContactId: String(row.dealer_contact_id),
    dealerName: String(row.dealer_name ?? ""),
    dealerPhone: String(row.dealer_phone ?? ""),
    truckOwnerContactId: String(row.truck_owner_contact_id),
    truckOwnerName: String(row.truck_owner_name ?? ""),
    truckOwnerPhone: String(row.truck_owner_phone ?? ""),
    truckId: String(row.truck_id),
    truckRegistration: String(row.truck_registration ?? ""),
    goodsDescription: (row.goods_description as string | null) ?? null,
    loadingLocation: (row.loading_location as string | null) ?? null,
    deliveryLocation: (row.delivery_location as string | null) ?? null,
    dieselPaise: row.diesel_paise == null ? null : decimals(row.diesel_paise),
    returnLoad:
      row.return_load === "empty" || row.return_load === "booked"
        ? (row.return_load as ReturnLoad)
        : null,
    dealerFreightPaise: decimals(row.dealer_freight_paise),
    truckOwnerFreightPaise: decimals(row.truck_owner_freight_paise),
    dealerInitialPercent: decimals(row.dealer_initial_percent),
    dealerRemainingPercent: decimals(row.dealer_remaining_percent),
    truckOwnerInitialPercent: decimals(row.truck_owner_initial_percent),
    truckOwnerRemainingPercent: decimals(row.truck_owner_remaining_percent),
    status: str(row.status, "in_transit") as ShipmentStatus,
    shipmentDate: dateOnlyRequired(row.shipment_date),
    deliveryDate: dateOnly(row.delivery_date),
    notes: (row.notes as string | null) ?? null,
    createdAt: iso(row.created_at) ?? new Date(0).toISOString(),
    updatedAt: iso(row.updated_at) ?? new Date(0).toISOString(),
  };
}

export function mapBalance(row: Row): ShipmentBalance {
  return {
    shipmentId: String(row.shipment_id),
    dealerFreightPaise: decimals(row.dealer_freight_paise),
    truckOwnerFreightPaise: decimals(row.truck_owner_freight_paise),
    grossDifferencePaise: decimals(row.gross_difference_paise),
    dealerReceivedPaise: decimals(row.dealer_received_paise),
    truckOwnerPaidPaise: decimals(row.truck_owner_paid_paise),
    dealerOutstandingPaise: decimals(row.dealer_outstanding_paise),
    truckOwnerOutstandingPaise: decimals(row.truck_owner_outstanding_paise),
    dealerInitialPaise: decimals(row.dealer_initial_paise),
    dealerRemainingPaise: decimals(row.dealer_remaining_paise),
    truckOwnerInitialPaise: decimals(row.truck_owner_initial_paise),
    truckOwnerRemainingPaise: decimals(row.truck_owner_remaining_paise),
  };
}

export function mapMilestone(row: Row): PaymentMilestone {
  return {
    id: String(row.id),
    shipmentId: String(row.shipment_id),
    side: str(row.side, "dealer_receivable") as PaymentMilestone["side"],
    sequence: num(row.sequence) ?? 1,
    name: String(row.name),
    amountPaise: decimals(row.amount_paise),
    percentage: num(row.percentage),
    status: str(row.status, "pending") as PaymentMilestone["status"],
    dueDate: dateOnly(row.due_date),
    completedAt: iso(row.completed_at),
    notes: (row.notes as string | null) ?? null,
  };
}

export function mapTransaction(row: Row): Transaction {
  return {
    id: String(row.id),
    shipmentId: String(row.shipment_id),
    shipmentReference: String(row.shipment_reference ?? ""),
    contactId: String(row.contact_id),
    contactName: String(row.contact_name ?? ""),
    direction: str(row.direction, "money_in") as Transaction["direction"],
    kind: str(row.kind, "payment") as Transaction["kind"],
    amountPaise: decimals(row.amount_paise),
    paymentDate: dateOnlyRequired(row.payment_date),
    paymentMethod: (row.payment_method as string | null) ?? null,
    referenceNumber: (row.reference_number as string | null) ?? null,
    notes: (row.notes as string | null) ?? null,
    idempotencyKey: (row.idempotency_key as string | null) ?? null,
    reversesTransactionId: (row.reverses_transaction_id as string | null) ?? null,
    isReversed: row.is_reversed === true || row.is_reversed === "t",
    createdAt: iso(row.created_at) ?? new Date(0).toISOString(),
  };
}

export function mapOutstanding(row: Row): OutstandingRow {
  return {
    shipmentId: String(row.shipment_id),
    referenceNumber: String(row.reference_number),
    shipmentDate: dateOnlyRequired(row.shipment_date),
    status: str(row.status, "in_transit") as ShipmentStatus,
    dieselPaise: row.diesel_paise == null ? null : decimals(row.diesel_paise),
    dealerFreightPaise: decimals(row.dealer_freight_paise),
    truckOwnerFreightPaise: decimals(row.truck_owner_freight_paise),
    contactId: String(row.contact_id),
    contactName: String(row.contact_name),
    contactPhone: String(row.contact_phone ?? ""),
    companyName: (row.company_name as string | null) ?? null,
    agreedPaise: decimals(row.agreed_paise),
    settledPaise: decimals(row.settled_paise),
    outstandingPaise: decimals(row.outstanding_paise),
    lastPaymentDate: dateOnly(row.last_payment_date),
    daysOutstanding: num(row.days_outstanding) ?? 0,
  };
}
