/**
 * Balances and reports.
 *
 * Every figure comes from agreed shipment amounts and valid transactions.
 * Reversed transactions do not count. Money owed to the broker (dealer
 * outstanding) and money the broker owes (truck-owner outstanding) are always
 * calculated and returned separately — never netted into one number.
 */

import { cache } from "react";
import { withUserContext } from "@/lib/db/connection";
import type { AppContext } from "@/lib/auth/context";
import { dateOnlyRequired } from "@/lib/db/map";
import { mapBalance, mapContact, mapOutstanding, mapShipment, mapTransaction } from "./map";
import type {
  Contact,
  OutstandingRow,
  PaymentDirection,
  Shipment,
  ShipmentBalance,
  Transaction,
} from "./types";
import { getBroker } from "./brokers";
import { NotFoundError } from "@/lib/services/errors";
import { z } from "zod";

/** SQL fragment: a transaction counts only when it is a payment/adjustment and is not reversed. */
const VALID_TRANSACTION = `t.kind in ('payment', 'adjustment')
  and not exists (select 1 from transactions r where r.reverses_transaction_id = t.id)`;

export interface OutstandingOptions {
  contactId?: string;
  minAmountPaise?: number;
  sort?: "amount_desc" | "amount_asc" | "oldest" | "newest";
  limit?: number;
}

const SORT_SQL: Record<NonNullable<OutstandingOptions["sort"]>, string> = {
  amount_desc: "outstanding_paise desc",
  amount_asc: "outstanding_paise asc",
  oldest: "shipment_date asc",
  newest: "shipment_date desc",
};

/**
 * Money to receive from dealers, or money to pay truck owners.
 * One row per shipment that still has an outstanding balance.
 */
export async function outstanding(
  ctx: AppContext,
  side: "receive" | "pay",
  options: OutstandingOptions = {},
): Promise<OutstandingRow[]> {
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 500);
  const order = SORT_SQL[options.sort ?? "oldest"];
  const isReceive = side === "receive";
  const contactFilter = z.string().uuid().optional().parse(options.contactId);

  const agreed = isReceive ? "bal.dealer_freight_paise" : "bal.truck_owner_freight_paise";
  const settled = isReceive ? "bal.dealer_received_paise" : "bal.truck_owner_paid_paise";
  const outstandingColumn = isReceive
    ? "bal.dealer_outstanding_paise"
    : "bal.truck_owner_outstanding_paise";
  const contactId = isReceive ? "s.dealer_contact_id" : "s.truck_owner_contact_id";
  const direction: PaymentDirection = isReceive ? "money_in" : "money_out";

  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `select s.id as shipment_id, s.reference_number, s.shipment_date, s.status, s.diesel_paise,
              s.dealer_freight_paise, s.truck_owner_freight_paise,
              c.id as contact_id, c.name as contact_name, c.phone as contact_phone,
              c.company_name,
              ${agreed} as agreed_paise,
              ${settled} as settled_paise,
              ${outstandingColumn} as outstanding_paise,
              (select max(t.payment_date) from transactions t
                where t.shipment_id = s.id and t.direction = $4::transaction_direction
                  and ${VALID_TRANSACTION}) as last_payment_date,
              (current_date - s.shipment_date)::int as days_outstanding
       from shipments s
       join contacts c on c.id = ${contactId} and c.broker_id = s.broker_id
       cross join lateral app.shipment_balance(s.id) bal
       where s.broker_id = $1
         and s.status <> 'cancelled'
         and ${outstandingColumn} > 0
         and ($2::uuid is null or ${contactId} = $2)
         and ($3::bigint is null or ${outstandingColumn} >= $3)
       order by ${order}
       limit $5`,
      [ctx.orgId, contactFilter ?? null, options.minAmountPaise ?? null, direction, limit],
    );
    return result.rows.map(mapOutstanding);
  });
}

export async function outstandingReceivables(
  ctx: AppContext,
  options: OutstandingOptions = {},
): Promise<OutstandingRow[]> {
  return outstanding(ctx, "receive", options);
}

export async function outstandingPayables(
  ctx: AppContext,
  options: OutstandingOptions = {},
): Promise<OutstandingRow[]> {
  return outstanding(ctx, "pay", options);
}

export interface MoneyPersonBalance {
  contactId: string;
  name: string;
  side: "receive" | "pay";
  amountPaise: number;
}

/** Outstanding money grouped by the person who owes it or is owed it. */
export async function moneyPeople(ctx: AppContext): Promise<MoneyPersonBalance[]> {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `select contact_id, contact_name, side, sum(amount_paise) as amount_paise
       from (
         select d.id as contact_id, d.name as contact_name, 'receive' as side,
                bal.dealer_outstanding_paise as amount_paise
         from shipments s
         join contacts d on d.id = s.dealer_contact_id and d.broker_id = s.broker_id
         cross join lateral app.shipment_balance(s.id) bal
         where s.broker_id = $1 and s.status <> 'cancelled'
         union all
         select o.id as contact_id, o.name as contact_name, 'pay' as side,
                bal.truck_owner_outstanding_paise as amount_paise
         from shipments s
         join contacts o on o.id = s.truck_owner_contact_id and o.broker_id = s.broker_id
         cross join lateral app.shipment_balance(s.id) bal
         where s.broker_id = $1 and s.status <> 'cancelled'
       ) balances
       where amount_paise > 0
       group by contact_id, contact_name, side
       having sum(amount_paise) > 0
       order by side, contact_name`,
      [ctx.orgId],
    );
    return result.rows.map((row) => ({
      contactId: String(row.contact_id),
      name: String(row.contact_name),
      side: String(row.side) as MoneyPersonBalance["side"],
      amountPaise: Number(row.amount_paise),
    }));
  });
}

export interface ContactShipment extends Shipment {
  balance: ShipmentBalance;
  asDealer: boolean;
  asTruckOwner: boolean;
}

export interface ContactAccount {
  contact: Contact;
  totals: {
    /** Money this contact still owes the broker. */
    receivablePaise: number;
    /** Money the broker still owes this contact. */
    payablePaise: number;
    dealerReceivedPaise: number;
    truckOwnerPaidPaise: number;
    /** receivable − payable for this contact. */
    netPaise: number;
  };
  shipments: ContactShipment[];
  transactions: Transaction[];
}

/** Everything about one contact: shipments on both sides, balances and payment history. */
export async function contactAccount(ctx: AppContext, contactId: string): Promise<ContactAccount> {
  return withUserContext(ctx.userId, async (sql) => {
    const contactRow = await sql.query(`select * from contacts where broker_id = $1 and id = $2`, [
      ctx.orgId,
      contactId,
    ]);
    if (contactRow.rows.length === 0) throw new NotFoundError("Contact");
    const contact = mapContact(contactRow.rows[0]);

    const shipmentRows = await sql.query(
      `select s.*,
              d.name as dealer_name, d.phone as dealer_phone,
              o.name as truck_owner_name, o.phone as truck_owner_phone,
              t.registration_number as truck_registration
       from shipments s
       join contacts d on d.id = s.dealer_contact_id and d.broker_id = s.broker_id
       join contacts o on o.id = s.truck_owner_contact_id and o.broker_id = s.broker_id
       join trucks t on t.id = s.truck_id and t.broker_id = s.broker_id
       where s.broker_id = $1 and (s.dealer_contact_id = $2 or s.truck_owner_contact_id = $2)
       order by s.shipment_date desc, s.created_at desc`,
      [ctx.orgId, contactId],
    );

    const shipments: ContactShipment[] = [];
    for (const row of shipmentRows.rows) {
      const balanceRows = await sql.query(`select * from app.shipment_balance($1)`, [row.id]);
      shipments.push({
        ...mapShipment(row),
        balance: mapBalance(balanceRows.rows[0]),
        asDealer: String(row.dealer_contact_id) === contactId,
        asTruckOwner: String(row.truck_owner_contact_id) === contactId,
      });
    }

    const totalsRows = await sql.query(
      `select
         coalesce(sum(case when s.dealer_contact_id = $2 then bal.dealer_outstanding_paise else 0 end), 0) as receivable,
         coalesce(sum(case when s.truck_owner_contact_id = $2 then bal.truck_owner_outstanding_paise else 0 end), 0) as payable,
         coalesce(sum(case when s.dealer_contact_id = $2 then bal.dealer_received_paise else 0 end), 0) as received,
         coalesce(sum(case when s.truck_owner_contact_id = $2 then bal.truck_owner_paid_paise else 0 end), 0) as paid
       from shipments s
       cross join lateral app.shipment_balance(s.id) bal
       where s.broker_id = $1
         and s.status <> 'cancelled'
         and (s.dealer_contact_id = $2 or s.truck_owner_contact_id = $2)`,
      [ctx.orgId, contactId],
    );
    const totals = totalsRows.rows[0];
    const receivablePaise = Number(totals?.receivable ?? 0);
    const payablePaise = Number(totals?.payable ?? 0);

    const transactionRows = await sql.query(
      `select t.*, s.reference_number as shipment_reference, c.name as contact_name,
              exists(select 1 from transactions r where r.reverses_transaction_id = t.id) as is_reversed
       from transactions t
       join shipments s on s.id = t.shipment_id and s.broker_id = t.broker_id
       join contacts c on c.id = t.contact_id and c.broker_id = t.broker_id
       where t.broker_id = $1 and t.contact_id = $2
       order by t.payment_date desc, t.created_at desc`,
      [ctx.orgId, contactId],
    );

    return {
      contact,
      totals: {
        receivablePaise,
        payablePaise,
        dealerReceivedPaise: Number(totals?.received ?? 0),
        truckOwnerPaidPaise: Number(totals?.paid ?? 0),
        netPaise: receivablePaise - payablePaise,
      },
      shipments,
      transactions: transactionRows.rows.map(mapTransaction),
    };
  });
}

export interface DashboardSummary {
  broker: { id: string; businessName: string; ownerName: string };
  totals: {
    receivablePaise: number;
    payablePaise: number;
    dealerReceivedPaise: number;
    truckOwnerPaidPaise: number;
    grossDifferencePaise: number;
  };
  counts: {
    contacts: number;
    trucks: number;
    shipments: number;
    activeShipments: number;
    receivablesPending: number;
    payablesPending: number;
  };
  recentPayments: { days: number; receivedPaise: number; paidPaise: number };
  recentShipments: Array<{
    id: string;
    referenceNumber: string;
    dealerName: string;
    shipmentDate: string;
    status: string;
    dealerOutstandingPaise: number;
    truckOwnerOutstandingPaise: number;
  }>;
}

/** One screen of numbers for the dashboard. Separate receive/pay totals. */
export async function dashboardSummary(ctx: AppContext): Promise<DashboardSummary> {
  const broker = await getBroker(ctx);

  return withUserContext(ctx.userId, async (sql) => {
    const totalsRows = await sql.query(
      `select
         coalesce(sum(bal.dealer_outstanding_paise) filter (where bal.dealer_outstanding_paise > 0), 0) as receivable,
         coalesce(sum(bal.truck_owner_outstanding_paise) filter (where bal.truck_owner_outstanding_paise > 0), 0) as payable,
         coalesce(sum(bal.dealer_received_paise), 0) as received,
         coalesce(sum(bal.truck_owner_paid_paise), 0) as paid,
         coalesce(sum(bal.gross_difference_paise), 0) as gross,
         count(*)::int as shipments,
         count(*) filter (where s.status in ('in_transit', 'delivered'))::int as active_shipments,
         count(*) filter (where bal.dealer_outstanding_paise > 0)::int as receivables_pending,
         count(*) filter (where bal.truck_owner_outstanding_paise > 0)::int as payables_pending
       from shipments s
       cross join lateral app.shipment_balance(s.id) bal
       where s.broker_id = $1 and s.status <> 'cancelled'`,
      [ctx.orgId],
    );
    const totals = totalsRows.rows[0] ?? {};

    const directoryRows = await sql.query(
      `select
         (select count(*) from contacts where broker_id = $1)::int as contacts,
         (select count(*) from trucks where broker_id = $1)::int as trucks`,
      [ctx.orgId],
    );
    const directory = directoryRows.rows[0] ?? {};

    const periodRows = await sql.query(
      `select t.direction, coalesce(sum(t.amount_paise), 0) as total, count(*)::int as n
       from transactions t
       where t.broker_id = $1
         and t.payment_date >= current_date - 29
         and t.kind in ('payment', 'adjustment')
         and not exists (select 1 from transactions r where r.reverses_transaction_id = t.id)
       group by t.direction`,
      [ctx.orgId],
    );
    const period = { days: 30, receivedPaise: 0, paidPaise: 0 };
    for (const row of periodRows.rows) {
      if (row.direction === "money_in") period.receivedPaise = Number(row.total);
      else period.paidPaise = Number(row.total);
    }

    const recentRows = await sql.query(
      `select s.id, s.reference_number, d.name as dealer_name, s.shipment_date, s.status,
              bal.dealer_outstanding_paise, bal.truck_owner_outstanding_paise
       from shipments s
       join contacts d on d.id = s.dealer_contact_id and d.broker_id = s.broker_id
       cross join lateral app.shipment_balance(s.id) bal
       where s.broker_id = $1
       order by s.shipment_date desc, s.created_at desc
       limit 5`,
      [ctx.orgId],
    );

    return {
      broker: { id: broker.id, businessName: broker.businessName, ownerName: broker.ownerName },
      totals: {
        receivablePaise: Number(totals.receivable ?? 0),
        payablePaise: Number(totals.payable ?? 0),
        dealerReceivedPaise: Number(totals.received ?? 0),
        truckOwnerPaidPaise: Number(totals.paid ?? 0),
        grossDifferencePaise: Number(totals.gross ?? 0),
      },
      counts: {
        contacts: Number(directory.contacts ?? 0),
        trucks: Number(directory.trucks ?? 0),
        shipments: Number(totals.shipments ?? 0),
        activeShipments: Number(totals.active_shipments ?? 0),
        receivablesPending: Number(totals.receivables_pending ?? 0),
        payablesPending: Number(totals.payables_pending ?? 0),
      },
      recentPayments: period,
      recentShipments: recentRows.rows.map((row) => ({
        id: String(row.id),
        referenceNumber: String(row.reference_number),
        dealerName: String(row.dealer_name),
        shipmentDate: dateOnlyRequired(row.shipment_date),
        status: String(row.status),
        dealerOutstandingPaise: Number(row.dealer_outstanding_paise),
        truckOwnerOutstandingPaise: Number(row.truck_owner_outstanding_paise),
      })),
    };
  });
}

export interface HomePerson {
  id: string;
  name: string;
  amountPaise: number;
}

export interface HomeOverview {
  receivablePaise: number;
  payablePaise: number;
  /** Top people who owe money, largest first. */
  receivablePeople: HomePerson[];
  /** Top people to pay, largest first, never a name already shown above. */
  payablePeople: HomePerson[];
}

const PEOPLE_LIMIT = 3;

/**
 * Everything the home screen shows, in one transaction: two totals and the few
 * people behind them. No name or number appears twice on that page.
 */
export const homeOverview = cache(async (ctx: AppContext): Promise<HomeOverview> => {
  // One statement: two totals and the few people behind them. One round trip
  // to a remote database instead of four.
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `with bal as (
         select s.dealer_contact_id, s.truck_owner_contact_id,
                b.dealer_outstanding_paise as dealer_paise,
                b.truck_owner_outstanding_paise as owner_paise
         from shipments s
         cross join lateral app.shipment_balance(s.id) b
         where s.broker_id = $1 and s.status <> 'cancelled'
       )
       select
         (select coalesce(sum(dealer_paise) filter (where dealer_paise > 0), 0) from bal) as receivable,
         (select coalesce(sum(owner_paise) filter (where owner_paise > 0), 0) from bal) as payable,
         (select coalesce(json_agg(p), '[]'::json) from (
            select c.id, c.name, sum(b.dealer_paise) as amount
            from bal b
            join contacts c on c.id = b.dealer_contact_id and c.broker_id = $1
            where b.dealer_paise > 0
            group by c.id, c.name
            order by amount desc
            limit $2
          ) p) as receivable_people,
         (select coalesce(json_agg(p), '[]'::json) from (
            select c.id, c.name, sum(b.owner_paise) as amount
            from bal b
            join contacts c on c.id = b.truck_owner_contact_id and c.broker_id = $1
            where b.owner_paise > 0
            group by c.id, c.name
            order by amount desc
            limit $2
          ) p) as payable_people`,
      [ctx.orgId, PEOPLE_LIMIT + 2],
    );

    const row = result.rows[0] ?? {};
    const toPeople = (value: unknown): HomePerson[] =>
      (Array.isArray(value) ? value : []).map((person) => ({
        id: String((person as Record<string, unknown>).id),
        name: String((person as Record<string, unknown>).name),
        amountPaise: Number((person as Record<string, unknown>).amount ?? 0),
      }));

    const receivablePeople = toPeople(row.receivable_people).slice(0, PEOPLE_LIMIT);
    const seen = new Set(receivablePeople.map((person) => person.name));
    const payablePeople = toPeople(row.payable_people)
      .filter((person) => !seen.has(person.name))
      .slice(0, PEOPLE_LIMIT);

    return {
      receivablePaise: Number(row.receivable ?? 0),
      payablePaise: Number(row.payable ?? 0),
      receivablePeople,
      payablePeople,
    };
  });
});

export interface OwnerBalance {
  id: string;
  name: string;
  phone: string;
  receivablePaise: number;
  payablePaise: number;
  /** Money already paid to this owner. */
  paidPaise: number;
}

/**
 * Every truck owner with both balances, in one query. Replaces the old
 * one-request-per-owner loop that made the owners page slow.
 */
export const ownerBalances = cache(async (ctx: AppContext): Promise<OwnerBalance[]> => {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `select c.id, c.name, c.phone,
              coalesce(sum(case when s.dealer_contact_id = c.id then bal.dealer_outstanding_paise else 0 end), 0) as receivable,
              coalesce(sum(case when s.truck_owner_contact_id = c.id then bal.truck_owner_outstanding_paise else 0 end), 0) as payable,
              coalesce(sum(case when s.truck_owner_contact_id = c.id then bal.truck_owner_paid_paise else 0 end), 0) as paid
       from contacts c
       left join shipments s
         on s.broker_id = c.broker_id
        and s.status <> 'cancelled'
        and (s.dealer_contact_id = c.id or s.truck_owner_contact_id = c.id)
       left join lateral app.shipment_balance(s.id) bal on true
       where c.broker_id = $1 and 'truck_owner' = any(c.roles::text[])
       group by c.id, c.name, c.phone
       order by c.name`,
      [ctx.orgId],
    );
    return result.rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      phone: String(row.phone ?? ""),
      receivablePaise: Number(row.receivable ?? 0),
      payablePaise: Number(row.payable ?? 0),
      paidPaise: Number(row.paid ?? 0),
    }));
  });
});

export interface DealerBalance {
  id: string;
  name: string;
  phone: string;
  receivablePaise: number;
  /** Money already received from this dealer. */
  receivedPaise: number;
}

/** Every dealer with the money still owed, in one query. */
export const dealerBalances = cache(async (ctx: AppContext): Promise<DealerBalance[]> => {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `select c.id, c.name, c.phone,
              coalesce(sum(case when s.dealer_contact_id = c.id then bal.dealer_outstanding_paise else 0 end), 0) as receivable,
              coalesce(sum(case when s.dealer_contact_id = c.id then bal.dealer_received_paise else 0 end), 0) as received
       from contacts c
       left join shipments s
         on s.broker_id = c.broker_id
        and s.status <> 'cancelled'
        and s.dealer_contact_id = c.id
       left join lateral app.shipment_balance(s.id) bal on true
       where c.broker_id = $1 and 'dealer' = any(c.roles::text[])
       group by c.id, c.name, c.phone
       order by c.name`,
      [ctx.orgId],
    );
    return result.rows.map((row) => ({
      id: String(row.id),
      name: String(row.name),
      phone: String(row.phone ?? ""),
      receivablePaise: Number(row.receivable ?? 0),
      receivedPaise: Number(row.received ?? 0),
    }));
  });
});

/** True when this company has at least one trip. Drives the start-here card. */
export async function hasAnyShipment(ctx: AppContext): Promise<boolean> {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query<{ n: number }>(
      `select count(*)::int as n from shipments where broker_id = $1`,
      [ctx.orgId],
    );
    return Number(result.rows[0]?.n ?? 0) > 0;
  });
}
