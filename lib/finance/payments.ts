/**
 * Payments: the only way money is recorded.
 *
 * Every payment is one append-only transaction row. A payment cannot exceed the
 * agreed amount (the database enforces this under a row lock), a repeated
 * submission with the same idempotency key returns the original record, and a
 * mistake is corrected with a reversal — never by editing history.
 */

import { withUserContext, type SqlClient } from "@/lib/db/connection";
import type { AppContext } from "@/lib/auth/context";
import type { PaymentDirection, Transaction } from "./types";
import { mapTransaction } from "./map";
import { paymentInputSchema, reversalInputSchema } from "./schemas";
import { audit } from "./brokers";
import { NotFoundError, UserFacingError } from "@/lib/services/errors";
import { clampPage, pageOf, PAGE_LIMITS, type Page, type PageParams } from "./pagination";
import { z } from "zod";
import { assertCanWrite } from "./access";
import { todayIso } from "@/lib/format";

const TRANSACTION_SELECT = `
  select t.*, s.reference_number as shipment_reference, c.name as contact_name,
         exists(select 1 from transactions r where r.reverses_transaction_id = t.id) as is_reversed
  from transactions t
  left join shipments s on s.id = t.shipment_id and s.broker_id = t.broker_id
  left join contacts c on c.id = t.contact_id and c.broker_id = t.broker_id
`;

export interface PaymentInput {
  shipmentId?: string | null;
  direction: PaymentDirection;
  amountPaise: number;
  paymentDate?: string;
  paymentMethod?: string | null;
  referenceNumber?: string | null;
  notes?: string | null;
  idempotencyKey: string;
  kind?: "payment" | "adjustment";
}

export interface PaymentResult {
  transaction: Transaction;
  duplicate: boolean;
}

export async function recordPayment(ctx: AppContext, input: PaymentInput): Promise<PaymentResult> {
  assertCanWrite(ctx);
  const parsed = paymentInputSchema.parse(input);

  return withUserContext(ctx.userId, async (sql) => {
    const shipmentId = parsed.shipmentId ?? null;
    let contactId: string | null = null;

    // A payment may be saved without a trip. Only a chosen trip is checked.
    if (shipmentId) {
      const shipment = await sql.query(
        `select dealer_contact_id, truck_owner_contact_id, status
         from shipments where broker_id = $1 and id = $2`,
        [ctx.orgId, shipmentId],
      );
      if (shipment.rows.length === 0) throw new NotFoundError("Shipment");
      const row = shipment.rows[0];
      if (row.status === "cancelled") {
        throw new UserFacingError("You cannot record a payment on a cancelled shipment.");
      }
      contactId =
        parsed.direction === "money_in"
          ? String(row.dealer_contact_id)
          : String(row.truck_owner_contact_id);
    }

    // Serialise identical submissions, then return the original if it exists.
    // This is checked BEFORE the overpayment trigger runs: a retry of the payment
    // that reached the agreed limit must return the first record, not an error.
    // The advisory lock is held until commit, so a parallel retry waits here.
    await sql.query(`select pg_advisory_xact_lock(hashtext($1)::bigint)`, [
      `${ctx.orgId}:${parsed.idempotencyKey}`,
    ]);
    const alreadyRecorded = await sql.query(
      `${TRANSACTION_SELECT} where t.broker_id = $1 and t.idempotency_key = $2`,
      [ctx.orgId, parsed.idempotencyKey],
    );
    if (alreadyRecorded.rows.length > 0) {
      return { transaction: mapTransaction(alreadyRecorded.rows[0]), duplicate: true };
    }

    // A unique-key failure aborts the whole transaction in Postgres. The savepoint
    // lets us look up the original payment and return it unchanged.
    await sql.exec("savepoint record_payment");
    let result;
    try {
      result = await sql.query(
        `insert into transactions (
           broker_id, shipment_id, contact_id, direction, kind, amount_paise,
           payment_date, payment_method, reference_number, notes, idempotency_key, created_by
         ) values (
           $1, $2, $3, $4, $5, $6,
           coalesce($7::date, current_date), $8, $9, $10, $11, $12
         ) returning id`,
        [
          ctx.orgId,
          shipmentId,
          contactId,
          parsed.direction,
          parsed.kind ?? "payment",
          parsed.amountPaise,
          parsed.paymentDate ?? todayIso(),
          parsed.paymentMethod ?? null,
          parsed.referenceNumber ?? null,
          parsed.notes ?? null,
          parsed.idempotencyKey,
          ctx.userId,
        ],
      );
      await sql.exec("release savepoint record_payment");
    } catch (error) {
      await sql.exec("rollback to savepoint record_payment");
      const err = error as { code?: string; constraint?: string; message?: string };
      if (err.code === "23505" && err.constraint?.includes("idempotency")) {
        const existing = await sql.query(
          `${TRANSACTION_SELECT} where t.broker_id = $1 and t.idempotency_key = $2`,
          [ctx.orgId, parsed.idempotencyKey],
        );
        if (existing.rows.length > 0) {
          return { transaction: mapTransaction(existing.rows[0]), duplicate: true };
        }
      }
      if ((err.code === "23514" || err.code === "23503") && err.message) {
        throw new UserFacingError(err.message);
      }
      throw error;
    }

    const id = String(result.rows[0].id);
    await audit(sql, ctx, "transaction.recorded", "transaction", id, {
      shipmentId,
      direction: parsed.direction,
      amountPaise: parsed.amountPaise,
      kind: parsed.kind ?? "payment",
    });

    const created = await sql.query(`${TRANSACTION_SELECT} where t.broker_id = $1 and t.id = $2`, [
      ctx.orgId,
      id,
    ]);
    return { transaction: mapTransaction(created.rows[0]), duplicate: false };
  });
}

/** Record money received from the dealer. */
export async function recordMoneyReceived(
  ctx: AppContext,
  input: Omit<PaymentInput, "direction">,
): Promise<PaymentResult> {
  return recordPayment(ctx, { ...input, direction: "money_in" });
}

/** Record money paid to the truck owner. */
export async function recordMoneyPaid(
  ctx: AppContext,
  input: Omit<PaymentInput, "direction">,
): Promise<PaymentResult> {
  return recordPayment(ctx, { ...input, direction: "money_out" });
}

export async function reverseTransaction(
  ctx: AppContext,
  transactionId: string,
  input: { reason: string },
): Promise<PaymentResult> {
  assertCanWrite(ctx);
  const parsed = reversalInputSchema.parse(input);

  return withUserContext(ctx.userId, async (sql) => {
    const original = await sql.query(`select * from transactions where broker_id = $1 and id = $2`, [
      ctx.orgId,
      transactionId,
    ]);
    if (original.rows.length === 0) throw new NotFoundError("Transaction");
    const row = original.rows[0];

    if (row.kind === "reversal") {
      throw new UserFacingError("A reversal cannot be reversed. Record a new payment instead.");
    }
    const already = await sql.query(
      `select id from transactions where broker_id = $1 and reverses_transaction_id = $2`,
      [ctx.orgId, transactionId],
    );
    if (already.rows.length > 0) {
      throw new UserFacingError("This transaction has already been reversed.");
    }

    let result;
    try {
      result = await sql.query(
        `insert into transactions (
           broker_id, shipment_id, contact_id, direction, kind, amount_paise,
           payment_date, notes, idempotency_key, reverses_transaction_id, created_by
         ) values ($1, $2, $3, $4, 'reversal', $5, $10::date, $6, $7, $8, $9)
         returning id`,
        [
          ctx.orgId,
          row.shipment_id,
          row.contact_id,
          row.direction,
          row.amount_paise,
          parsed.reason,
          `reversal:${transactionId}`,
          transactionId,
          ctx.userId,
          todayIso(),
        ],
      );
    } catch (error) {
      const err = error as { code?: string; message?: string };
      if ((err.code === "23514" || err.code === "23503") && err.message) {
        throw new UserFacingError(err.message);
      }
      throw error;
    }

    const id = String(result.rows[0].id);
    await audit(sql, ctx, "transaction.reversed", "transaction", id, {
      reversesTransactionId: transactionId,
      amountPaise: Number(row.amount_paise),
      reason: parsed.reason,
    });

    const created = await sql.query(`${TRANSACTION_SELECT} where t.broker_id = $1 and t.id = $2`, [
      ctx.orgId,
      id,
    ]);
    return { transaction: mapTransaction(created.rows[0]), duplicate: false };
  });
}

export interface TransactionListOptions {
  shipmentId?: string;
  contactId?: string;
  direction?: PaymentDirection;
  limit?: number;
}

export async function listTransactions(
  ctx: AppContext,
  options: TransactionListOptions = {},
): Promise<Transaction[]> {
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 500);
  const shipmentId = z.string().uuid().optional().parse(options.shipmentId);
  const contactId = z.string().uuid().optional().parse(options.contactId);
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `${TRANSACTION_SELECT}
       where t.broker_id = $1
         and ($2::uuid is null or t.shipment_id = $2)
         and ($3::uuid is null or t.contact_id = $3)
         and ($4::text is null or t.direction = $4::transaction_direction)
       order by t.payment_date desc, t.created_at desc, t.id
       limit $5`,
      [ctx.orgId, shipmentId ?? null, contactId ?? null, options.direction ?? null, limit],
    );
    return result.rows.map(mapTransaction);
  });
}

/** Paginated payment history for the API. */
export async function listTransactionsPage(
  ctx: AppContext,
  options: TransactionListOptions & PageParams = {},
): Promise<Page<Transaction>> {
  const shipmentId = z.string().uuid().optional().parse(options.shipmentId);
  const contactId = z.string().uuid().optional().parse(options.contactId);
  const { limit, offset } = clampPage(options, PAGE_LIMITS.payments);

  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `select t.*, s.reference_number as shipment_reference, c.name as contact_name,
              exists(select 1 from transactions r where r.reverses_transaction_id = t.id) as is_reversed,
              count(*) over() as total_count
       from transactions t
       left join shipments s on s.id = t.shipment_id and s.broker_id = t.broker_id
       left join contacts c on c.id = t.contact_id and c.broker_id = t.broker_id
       where t.broker_id = $1
         and ($2::uuid is null or t.shipment_id = $2)
         and ($3::uuid is null or t.contact_id = $3)
         and ($4::text is null or t.direction = $4::transaction_direction)
       order by t.payment_date desc, t.created_at desc, t.id
       limit $5 offset $6`,
      [ctx.orgId, shipmentId ?? null, contactId ?? null, options.direction ?? null, limit, offset],
    );
    const total = result.rows.length > 0 ? Number(result.rows[0].total_count) : 0;
    return pageOf(result.rows.map(mapTransaction), total, limit, offset);
  });
}

/** Total valid money received and paid, across all pages of history. */
export async function paymentTotals(
  ctx: AppContext,
): Promise<{ receivedPaise: number; paidPaise: number }> {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `select
         coalesce(sum(case when t.direction = 'money_in' then t.amount_paise else 0 end), 0) as received,
         coalesce(sum(case when t.direction = 'money_out' then t.amount_paise else 0 end), 0) as paid
       from transactions t
       where t.broker_id = $1
         and t.kind in ('payment', 'adjustment')
         and not exists (select 1 from transactions r where r.reverses_transaction_id = t.id)`,
      [ctx.orgId],
    );
    const row = (result.rows[0] ?? {}) as { received?: string | number; paid?: string | number };
    return { receivedPaise: Number(row.received ?? 0), paidPaise: Number(row.paid ?? 0) };
  });
}
