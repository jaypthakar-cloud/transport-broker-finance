/** Shared finance types. Amounts are integer paise unless the field says otherwise. */

export type ContactRole = "dealer" | "truck_owner";
export type ShipmentStatus = "draft" | "in_transit" | "delivered" | "completed" | "cancelled";
export type MilestoneSide = "dealer_receivable" | "truck_owner_payable";
export type MilestoneStatus = "pending" | "due" | "completed" | "cancelled";
export type PaymentDirection = "money_in" | "money_out";
export type TransactionKind = "payment" | "adjustment" | "reversal";
export type ReturnLoad = "empty" | "booked";

export interface Broker {
  id: string;
  businessName: string;
  ownerName: string;
  phone: string;
  email: string | null;
  preferredLanguage: string;
  createdAt: string;
}

export interface Contact {
  id: string;
  brokerId: string;
  name: string;
  phone: string;
  phoneNormalized: string | null;
  companyName: string | null;
  address: string | null;
  roles: ContactRole[];
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Truck {
  id: string;
  brokerId: string;
  registrationNumber: string;
  registrationNormalized: string | null;
  vehicleType: string | null;
  ownerContactId: string;
  ownerName?: string | null;
  ownerPhone?: string | null;
  notes: string | null;
  createdAt: string;
}

export interface Shipment {
  id: string;
  brokerId: string;
  referenceNumber: string;
  dealerContactId: string;
  dealerName: string;
  dealerPhone: string;
  truckOwnerContactId: string;
  truckOwnerName: string;
  truckOwnerPhone: string;
  truckId: string;
  truckRegistration: string;
  goodsDescription: string | null;
  loadingLocation: string | null;
  deliveryLocation: string | null;
  dieselPaise: number | null;
  returnLoad: ReturnLoad | null;
  dealerFreightPaise: number;
  truckOwnerFreightPaise: number;
  dealerInitialPercent: number;
  dealerRemainingPercent: number;
  truckOwnerInitialPercent: number;
  truckOwnerRemainingPercent: number;
  status: ShipmentStatus;
  shipmentDate: string;
  deliveryDate: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ShipmentBalance {
  shipmentId: string;
  dealerFreightPaise: number;
  truckOwnerFreightPaise: number;
  grossDifferencePaise: number;
  dealerReceivedPaise: number;
  truckOwnerPaidPaise: number;
  dealerOutstandingPaise: number;
  truckOwnerOutstandingPaise: number;
  dealerInitialPaise: number;
  dealerRemainingPaise: number;
  truckOwnerInitialPaise: number;
  truckOwnerRemainingPaise: number;
}

export interface PaymentMilestone {
  id: string;
  shipmentId: string;
  side: MilestoneSide;
  sequence: number;
  name: string;
  amountPaise: number;
  percentage: number | null;
  status: MilestoneStatus;
  dueDate: string | null;
  completedAt: string | null;
  notes: string | null;
}

export interface Transaction {
  id: string;
  shipmentId: string;
  shipmentReference: string;
  contactId: string;
  contactName: string;
  direction: PaymentDirection;
  kind: TransactionKind;
  amountPaise: number;
  paymentDate: string;
  paymentMethod: string | null;
  referenceNumber: string | null;
  notes: string | null;
  idempotencyKey: string | null;
  reversesTransactionId: string | null;
  isReversed: boolean;
  createdAt: string;
}

export interface ShipmentDetail extends Shipment {
  balance: ShipmentBalance;
  milestones: PaymentMilestone[];
  transactions: Transaction[];
}

export interface OutstandingRow {
  shipmentId: string;
  referenceNumber: string;
  shipmentDate: string;
  status: ShipmentStatus;
  dieselPaise: number | null;
  dealerFreightPaise: number;
  truckOwnerFreightPaise: number;
  contactId: string;
  contactName: string;
  contactPhone: string;
  companyName: string | null;
  agreedPaise: number;
  settledPaise: number;
  outstandingPaise: number;
  lastPaymentDate: string | null;
  daysOutstanding: number;
}
