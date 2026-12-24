/**
 * Shipments.
 *
 * A shipment joins one dealer, one truck owner and one truck. The dealer
 * freight and the truck-owner freight are independent, and each side has its
 * own initial/remaining percentages. Creating a shipment also creates its
 * default payment milestones (in the database) so the schedule can be edited
 * later without changing the agreed freight.
 */

import { withUserContext, type SqlClient, type Row } from "@/lib/db/connection";
import type { AppContext } from "@/lib/auth/context";
import { mapBalance, mapMilestone, mapShipment, mapTransaction } from "./map";
import {
  milestoneUpdateSchema,
  resolvePercentPair,
  shipmentInputSchema,
  shipmentStatusSchema,
  shipmentUpdateSchema,
} from "./schemas";
import type { MilestoneStatus, PaymentMilestone, ReturnLoad, Shipment, ShipmentDetail, ShipmentStatus } from "./types";
import { audit, ensureBrokerRow } from "./brokers";
import { ensureContactRole } from "./contacts";
import { NotFoundError, UserFacingError } from "@/lib/services/errors";
import { clampPage, pageOf, PAGE_LIMITS, type Page, type PageParams } from "./pagination";
import { todayIso } from "@/lib/format";
import { z } from "zod";
import { assertCanWrite } from "./access";

const SHIPMENT_SELECT = `
  select s.*,
         d.name as dealer_name, d.phone as dealer_phone,
         o.name as truck_owner_name, o.phone as truck_owner_phone,
         t.registration_number as truck_registration
  from shipments s
  join contacts d on d.id = s.dealer_contact_id and d.broker_id = s.broker_id
  join contacts o on o.id = s.truck_owner_contact_id and o.broker_id = s.broker_id
  join trucks t on t.id = s.truck_id and t.broker_id = s.broker_id
`;

/** Balance columns from the lateral join. Without them the list shows zero balances. */
const BALANCE_COLUMNS = `
  bal.dealer_received_paise, bal.truck_owner_paid_paise,
  bal.dealer_outstanding_paise, bal.truck_owner_outstanding_paise,
  bal.gross_difference_paise,
  bal.dealer_initial_paise, bal.dealer_remaining_paise,
  bal.truck_owner_initial_paise, bal.truck_owner_remaining_paise`;

/** Shipment select with the balance columns added to the select list. */
const SHIPMENT_SELECT_BALANCED = SHIPMENT_SELECT.replace(
  "select s.*,",
  `select s.*,${BALANCE_COLUMNS},`,
);

const TRANSACTION_SELECT = `
  select t.*, s.reference_number as shipment_reference, c.name as contact_name,
         exists(select 1 from transactions r where r.reverses_transaction_id = t.id) as is_reversed
  from transactions t
  join shipments s on s.id = t.shipment_id and s.broker_id = t.broker_id
  join contacts c on c.id = t.contact_id and c.broker_id = t.broker_id
`;

export interface ShipmentInput {
  dealerContactId: string;
  truckOwnerContactId: string;
  truckId: string;
  referenceNumber?: string | null;
  goodsDescription?: string | null;
  loadingLocation?: string | null;
  deliveryLocation?: string | null;
  dieselPaise?: number | null;
  returnLoad?: ReturnLoad | null;
  dealerFreightPaise: number;
  truckOwnerFreightPaise: number;
  dealerInitialPercent?: number;
  dealerRemainingPercent?: number;
  truckOwnerInitialPercent?: number;
  truckOwnerRemainingPercent?: number;
  status?: ShipmentStatus;
  shipmentDate?: string;
  deliveryDate?: string | null;
  notes?: string | null;
}

export interface ShipmentListOptions {
  status?: ShipmentStatus;
  contactId?: string;
  q?: string;
  period?: string;
  limit?: number;
}

export async function createShipment(ctx: AppContext, input: ShipmentInput): Promise<ShipmentDetail> {
  assertCanWrite(ctx);
  const parsed = shipmentInputSchema.parse(input);
  const dealerSplit = resolvePercentPair(
    parsed.dealerInitialPercent,
    parsed.dealerRemainingPercent,
    "Dealer",
  );
  const ownerSplit = resolvePercentPair(
    parsed.truckOwnerInitialPercent,
    parsed.truckOwnerRemainingPercent,
    "Truck owner",
  );

  return withUserContext(ctx.userId, async (sql) => {
    await ensureBrokerRow(sql, ctx);

    const dealer = await sql.query(`select id from contacts where broker_id = $1 and id = $2`, [
      ctx.orgId,
      parsed.dealerContactId,
    ]);
    if (dealer.rows.length === 0) throw new NotFoundError("Dealer contact");

    const owner = await sql.query(`select id from contacts where broker_id = $1 and id = $2`, [
      ctx.orgId,
      parsed.truckOwnerContactId,
    ]);
    if (owner.rows.length === 0) throw new NotFoundError("Truck owner contact");

    await ensureContactRole(sql, ctx, parsed.dealerContactId, "dealer");
    await ensureContactRole(sql, ctx, parsed.truckOwnerContactId, "truck_owner");

    let result;
    try {
      result = await sql.query<{ id: string }>(
        `insert into shipments (
           broker_id, reference_number, dealer_contact_id, truck_owner_contact_id, truck_id,
           goods_description, loading_location, delivery_location,
           diesel_paise, return_load,
           dealer_freight_paise, truck_owner_freight_paise,
           dealer_initial_percent, dealer_remaining_percent,
           truck_owner_initial_percent, truck_owner_remaining_percent,
           status, shipment_date, delivery_date, notes, created_by
         ) values (
           $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
           $11, $12, $13, $14, $15, $16, $17,
           coalesce($18::date, current_date), $19, $20, $21
         ) returning id`,
        [
          ctx.orgId,
          parsed.referenceNumber ?? null,
          parsed.dealerContactId,
          parsed.truckOwnerContactId,
          parsed.truckId,
          parsed.goodsDescription ?? null,
          parsed.loadingLocation ?? null,
          parsed.deliveryLocation ?? null,
          parsed.dieselPaise ?? null,
          parsed.returnLoad ?? null,
          parsed.dealerFreightPaise,
          parsed.truckOwnerFreightPaise,
          dealerSplit.initialPercent,
          dealerSplit.remainingPercent,
          ownerSplit.initialPercent,
          ownerSplit.remainingPercent,
          parsed.status ?? "in_transit",
          parsed.shipmentDate ?? todayIso(),
          parsed.deliveryDate ?? null,
          parsed.notes ?? null,
          ctx.userId,
        ],
      );
    } catch (error) {
      const err = error as { code?: string; constraint?: string; message?: string };
      if (err.code === "23505" && err.constraint?.includes("reference")) {
        throw new UserFacingError("A shipment with this reference number already exists.");
      }
      if (err.code === "23514" && err.message) throw new UserFacingError(err.message);
      throw error;
    }

    const id = result.rows[0].id;
    await audit(sql, ctx, "shipment.created", "shipment", id, {
      dealerContactId: parsed.dealerContactId,
      truckOwnerContactId: parsed.truckOwnerContactId,
      dealerFreightPaise: parsed.dealerFreightPaise,
      truckOwnerFreightPaise: parsed.truckOwnerFreightPaise,
    });
    return loadShipment(sql, ctx.orgId, id);
  });
}

export async function getShipment(ctx: AppContext, shipmentId: string): Promise<ShipmentDetail> {
  return withUserContext(ctx.userId, (sql) => loadShipment(sql, ctx.orgId, shipmentId));
}

export async function listShipments(
  ctx: AppContext,
  options: ShipmentListOptions = {},
): Promise<Array<Shipment & { balance: ReturnType<typeof mapBalance> }>> {
  const status = options.status ? shipmentStatusSchema.parse(options.status) : null;
  const q = (options.q ?? "").trim();
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const contactId = z.string().uuid().optional().parse(options.contactId);

  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `${SHIPMENT_SELECT_BALANCED}
       cross join lateral app.shipment_balance(s.id) bal
       where s.broker_id = $1
         and ($2::text is null or s.status = $2::shipment_status)
         and ($3::uuid is null or s.dealer_contact_id = $3 or s.truck_owner_contact_id = $3)
         and ($4 = '' or s.reference_number ilike '%' || $4 || '%'
              or d.name ilike '%' || $4 || '%' or o.name ilike '%' || $4 || '%'
              or s.goods_description ilike '%' || $4 || '%'
              or s.loading_location ilike '%' || $4 || '%'
              or s.delivery_location ilike '%' || $4 || '%'
              or t.registration_normalized like '%' || upper(regexp_replace($4, '[^A-Za-z0-9]', '', 'g')) || '%')
       order by s.shipment_date desc, s.created_at desc
       limit $5`,
      [ctx.orgId, status, contactId ?? null, q, limit],
    );
    return result.rows.map((row) => ({
      ...mapShipment(row),
      balance: mapBalance({ ...row, shipment_id: row.id }),
    }));
  });
}

export interface ShipmentListItem extends Shipment {
  balance: ReturnType<typeof mapBalance>;
}

/** Paginated shipment list for the API. Same filters as `listShipments`. */
export async function listShipmentsPage(
  ctx: AppContext,
  options: ShipmentListOptions & PageParams = {},
): Promise<Page<ShipmentListItem>> {
  const status = options.status ? shipmentStatusSchema.parse(options.status) : null;
  const q = (options.q ?? "").trim();
  const contactId = z.string().uuid().optional().parse(options.contactId);
  const monthOnly = options.period === "month";
  const { limit, offset } = clampPage(options, PAGE_LIMITS.shipments);

  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `${SHIPMENT_SELECT_BALANCED.replace("from shipments s", ", count(*) over() as total_count from shipments s")}
       cross join lateral app.shipment_balance(s.id) bal
       where s.broker_id = $1
         and ($2::text is null or s.status = $2::shipment_status)
         and ($3::uuid is null or s.dealer_contact_id = $3 or s.truck_owner_contact_id = $3)
         and ($4 = '' or s.reference_number ilike '%' || $4 || '%'
              or d.name ilike '%' || $4 || '%' or o.name ilike '%' || $4 || '%'
              or s.goods_description ilike '%' || $4 || '%'
              or s.loading_location ilike '%' || $4 || '%'
              or s.delivery_location ilike '%' || $4 || '%'
              or t.registration_normalized like '%' || upper(regexp_replace($4, '[^A-Za-z0-9]', '', 'g')) || '%')
         and (not $5::boolean or s.shipment_date >= date_trunc('month', current_date)::date)
       order by s.shipment_date desc, s.created_at desc, s.id
       limit $6 offset $7`,
      [ctx.orgId, status, contactId ?? null, q, monthOnly, limit, offset],
    );
    const total = result.rows.length > 0 ? Number(result.rows[0].total_count) : 0;
    const items = result.rows.map((row) => ({
      ...mapShipment(row),
      balance: mapBalance({ ...row, shipment_id: row.id }),
    }));
    return pageOf(items, total, limit, offset);
  });
}

export async function updateShipmentStatus(
  ctx: AppContext,
  shipmentId: string,
  status: ShipmentStatus,
): Promise<ShipmentDetail> {
  assertCanWrite(ctx);
  const next = shipmentStatusSchema.parse(status);
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `update shipments set status = $3, delivery_date = case
         when $3::shipment_status in ('delivered', 'completed') and delivery_date is null then current_date
         else delivery_date end
       where broker_id = $1 and id = $2 returning id`,
      [ctx.orgId, shipmentId, next],
    );
    if (result.rows.length === 0) throw new NotFoundError("Shipment");
    await audit(sql, ctx, "shipment.status_changed", "shipment", shipmentId, { status: next });
    return loadShipment(sql, ctx.orgId, shipmentId);
  });
}

export interface ShipmentUpdateInput {
  status?: ShipmentStatus;
  dealerContactId?: string;
  truckOwnerContactId?: string;
  truckId?: string;
  referenceNumber?: string | null;
  shipmentDate?: string;
  goodsDescription?: string | null;
  loadingLocation?: string | null;
  deliveryLocation?: string | null;
  dieselPaise?: number | null;
  returnLoad?: ReturnLoad | null;
  deliveryDate?: string | null;
  notes?: string | null;
  dealerFreightPaise?: number;
  truckOwnerFreightPaise?: number;
}

/**
 * Update the descriptive fields or agreed amounts of a shipment.
 * The database refuses a reduction below money already received or paid, and
 * refuses a change of dealer, truck owner or truck once a payment exists.
 */
export async function updateShipment(
  ctx: AppContext,
  shipmentId: string,
  input: ShipmentUpdateInput,
): Promise<ShipmentDetail> {
  assertCanWrite(ctx);
  const patch = shipmentUpdateSchema.parse(input);

  return withUserContext(ctx.userId, async (sql) => {
    const currentRows = await sql.query(`select * from shipments where broker_id = $1 and id = $2`, [
      ctx.orgId,
      shipmentId,
    ]);
    if (currentRows.rows.length === 0) throw new NotFoundError("Shipment");
    const current = currentRows.rows[0];

    const merged = {
      status: patch.status ?? current.status,
      dealerContactId: patch.dealerContactId ?? current.dealer_contact_id,
      truckOwnerContactId: patch.truckOwnerContactId ?? current.truck_owner_contact_id,
      truckId: patch.truckId ?? current.truck_id,
      referenceNumber:
        "referenceNumber" in patch ? patch.referenceNumber : current.reference_number,
      shipmentDate: patch.shipmentDate ?? current.shipment_date,
      goodsDescription: "goodsDescription" in patch ? patch.goodsDescription : current.goods_description,
      loadingLocation: "loadingLocation" in patch ? patch.loadingLocation : current.loading_location,
      deliveryLocation: "deliveryLocation" in patch ? patch.deliveryLocation : current.delivery_location,
      dieselPaise:
        "dieselPaise" in patch
          ? patch.dieselPaise
          : current.diesel_paise == null
            ? null
            : Number(current.diesel_paise),
      returnLoad: "returnLoad" in patch ? patch.returnLoad : (current.return_load as ReturnLoad | null),
      deliveryDate: "deliveryDate" in patch ? patch.deliveryDate : current.delivery_date,
      notes: "notes" in patch ? patch.notes : current.notes,
      dealerFreightPaise: patch.dealerFreightPaise ?? Number(current.dealer_freight_paise),
      truckOwnerFreightPaise:
        patch.truckOwnerFreightPaise ?? Number(current.truck_owner_freight_paise),
    };

    try {
      await sql.query(
        `update shipments set
           status = $3::shipment_status,
           dealer_contact_id = $13,
           truck_owner_contact_id = $14,
           truck_id = $15,
           reference_number = $16,
           shipment_date = $17::date,
           goods_description = $4,
           loading_location = $5,
           delivery_location = $6,
           diesel_paise = $11,
           return_load = $12,
           notes = $8,
           dealer_freight_paise = $9,
           truck_owner_freight_paise = $10,
           delivery_date = case
             when $3::shipment_status in ('delivered', 'completed') and $7::date is null then current_date
             else $7::date end
         where broker_id = $1 and id = $2`,
        [
          ctx.orgId,
          shipmentId,
          merged.status,
          merged.goodsDescription ?? null,
          merged.loadingLocation ?? null,
          merged.deliveryLocation ?? null,
          merged.deliveryDate ?? null,
          merged.notes ?? null,
          merged.dealerFreightPaise,
          merged.truckOwnerFreightPaise,
          merged.dieselPaise ?? null,
          merged.returnLoad ?? null,
          merged.dealerContactId,
          merged.truckOwnerContactId,
          merged.truckId,
          merged.referenceNumber ?? null,
          merged.shipmentDate,
        ],
      );
    } catch (error) {
      const err = error as { code?: string; constraint?: string; message?: string };
      if (err.code === "23505" && err.constraint?.includes("reference")) {
        throw new UserFacingError("A shipment with this reference number already exists.");
      }
      if (err.code === "23514") {
        if (err.constraint === "shipments_dates") {
          throw new UserFacingError("The delivery date cannot be before the shipment date.");
        }
        throw new UserFacingError(err.message ?? "This change would break a financial rule.");
      }
      throw error;
    }

    await audit(sql, ctx, "shipment.updated", "shipment", shipmentId, {
      changed: Object.keys(patch),
      dealerFreightPaise: merged.dealerFreightPaise,
      truckOwnerFreightPaise: merged.truckOwnerFreightPaise,
    });
    return loadShipment(sql, ctx.orgId, shipmentId);
  });
}

export async function updateMilestone(
  ctx: AppContext,
  milestoneId: string,
  input: { name?: string; status?: MilestoneStatus; dueDate?: string | null; amountPaise?: number; notes?: string | null },
): Promise<PaymentMilestone> {
  assertCanWrite(ctx);
  const parsed = milestoneUpdateSchema.parse(input);
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `update payment_milestones set
         name = coalesce($3, name),
         status = coalesce($4::milestone_status, status),
         due_date = case when $5::boolean then $6::date else due_date end,
         amount_paise = coalesce($7, amount_paise),
         notes = case when $8::boolean then $9 else notes end,
         completed_at = case
           when $4::milestone_status = 'completed' then coalesce(completed_at, now())
           when $4::milestone_status is not null then null
           else completed_at end
       where broker_id = $1 and id = $2
       returning *`,
      [
        ctx.orgId,
        milestoneId,
        parsed.name ?? null,
        parsed.status ?? null,
        "dueDate" in parsed,
        parsed.dueDate ?? null,
        parsed.amountPaise ?? null,
        "notes" in parsed,
        parsed.notes ?? null,
      ],
    );
    if (result.rows.length === 0) throw new NotFoundError("Payment milestone");
    await audit(sql, ctx, "milestone.updated", "payment_milestone", milestoneId, {
      changed: Object.keys(parsed),
    });
    return mapMilestone(result.rows[0]);
  });
}

/** Load everything the frontend needs for one shipment, inside the caller's transaction. */
export async function loadShipment(
  sql: SqlClient,
  brokerId: string,
  shipmentId: string,
): Promise<ShipmentDetail> {
  const shipmentRow = await sql.query(`${SHIPMENT_SELECT} where s.broker_id = $1 and s.id = $2`, [
    brokerId,
    shipmentId,
  ]);
  if (shipmentRow.rows.length === 0) throw new NotFoundError("Shipment");
  const shipment = mapShipment(shipmentRow.rows[0]);

  const balanceRows = await sql.query(`select * from app.shipment_balance($1)`, [shipmentId]);
  const balance = mapBalance(balanceRows.rows[0]);

  const milestoneRows = await sql.query(
    `select * from payment_milestones where broker_id = $1 and shipment_id = $2
     order by side, sequence`,
    [brokerId, shipmentId],
  );

  const transactionRows = await sql.query(
    `${TRANSACTION_SELECT} where t.broker_id = $1 and t.shipment_id = $2
     order by t.payment_date, t.created_at`,
    [brokerId, shipmentId],
  );

  return {
    ...shipment,
    balance,
    milestones: milestoneRows.rows.map(mapMilestone),
    transactions: transactionRows.rows.map(mapTransaction),
  };
}

export function rowToShipment(row: Row): Shipment {
  return mapShipment(row);
}
