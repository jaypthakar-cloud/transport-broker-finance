/**
 * The dashboard numbers in one request.
 *
 * One SQL statement returns everything the screen shows, so the first paint has
 * real numbers and the page costs one round trip to the database.
 */

import { cache } from "react";
import { withUserContext } from "@/lib/db/connection";
import type { AppContext } from "@/lib/auth/context";

export interface DashboardData {
  receivedPaise: number;
  receivedCount: number;
  paidPaise: number;
  paidCount: number;
  receivablePaise: number;
  payablePaise: number;
  receivableCustomers: number;
  payableOwners: number;
  openShipments: number;
  dieselMonthPaise: number;
  hasShipments: boolean;
  transactions: Array<{
    id: string;
    date: string;
    party: string;
    direction: "money_in" | "money_out";
    amountPaise: number;
    reference: string | null;
  }>;
  shipments: Array<{
    id: string;
    referenceNumber: string;
    date: string;
    from: string | null;
    to: string | null;
    customer: string;
    owner: string;
    truck: string;
    status: string;
    dieselPaise: number | null;
    dealerOutstandingPaise: number;
    ownerOutstandingPaise: number;
  }>;
  collect: Array<{ id: string; name: string; amountPaise: number; reference: string }>;
  pay: Array<{ id: string; name: string; amountPaise: number; reference: string }>;
}

interface Row {
  received: string | number;
  received_n: number;
  paid: string | number;
  paid_n: number;
  receivable: string | number;
  payable: string | number;
  receivable_customers: number;
  payable_owners: number;
  open_shipments: number;
  diesel_month: string | number;
  has_shipments: boolean;
  transactions: JsonRow[] | null;
  shipments: JsonRow[] | null;
  collect: JsonRow[] | null;
  pay: JsonRow[] | null;
}

type JsonRow = Record<string, unknown>;

function list(value: JsonRow[] | null): JsonRow[] {
  return Array.isArray(value) ? value : [];
}

export const dashboardData = cache(async (ctx: AppContext): Promise<DashboardData> => {
  return withUserContext(ctx.userId, async (sql) => {
    const result = await sql.query(
      `with bal as (
         select s.id, s.reference_number, s.shipment_date, s.status,
                s.loading_location, s.delivery_location, s.diesel_paise,
                d.name as customer, o.name as owner, tr.registration_number as truck,
                b.dealer_outstanding_paise as dealer_paise,
                b.truck_owner_outstanding_paise as owner_paise
         from shipments s
         join contacts d on d.id = s.dealer_contact_id and d.broker_id = s.broker_id
         join contacts o on o.id = s.truck_owner_contact_id and o.broker_id = s.broker_id
         join trucks tr on tr.id = s.truck_id and tr.broker_id = s.broker_id
         cross join lateral app.shipment_balance(s.id) b
         where s.broker_id = $1 and s.status <> 'cancelled'
       ),
       valid as (
         select t.id, t.payment_date, t.direction, t.amount_paise, t.reference_number,
                c.name as party
         from transactions t
         join contacts c on c.id = t.contact_id and c.broker_id = t.broker_id
         where t.broker_id = $1
           and t.kind in ('payment', 'adjustment')
           and not exists (select 1 from transactions r where r.reverses_transaction_id = t.id)
       )
       select
         (select coalesce(sum(amount_paise), 0) from valid
           where direction = 'money_in' and payment_date >= date_trunc('month', current_date)) as received,
         (select count(*) from valid
           where direction = 'money_in' and payment_date >= date_trunc('month', current_date)) as received_n,
         (select coalesce(sum(amount_paise), 0) from valid
           where direction = 'money_out' and payment_date >= date_trunc('month', current_date)) as paid,
         (select count(*) from valid
           where direction = 'money_out' and payment_date >= date_trunc('month', current_date)) as paid_n,
         (select coalesce(sum(dealer_paise), 0) from bal where dealer_paise > 0) as receivable,
         (select coalesce(sum(owner_paise), 0) from bal where owner_paise > 0) as payable,
         (select count(*) from (select 1 from bal where dealer_paise > 0 group by customer) c) as receivable_customers,
         (select count(*) from (select 1 from bal where owner_paise > 0 group by owner) o) as payable_owners,
         (select count(*) from bal where status in ('in_transit', 'delivered')) as open_shipments,
         (select coalesce(sum(s.diesel_paise), 0) from shipments s
           where s.broker_id = $1
             and s.diesel_paise is not null
             and (s.shipment_date >= date_trunc('month', current_date)
                  or s.created_at >= date_trunc('month', current_date))) as diesel_month,
         (select exists(select 1 from shipments where broker_id = $1)) as has_shipments,
         (select json_agg(x) from (
            select id, payment_date as date, party, direction, amount_paise, reference_number as reference
            from valid
            order by payment_date desc, id desc
            limit 8
          ) x) as transactions,
         (select json_agg(x) from (
            select id, reference_number, shipment_date as date, loading_location as from_place,
                   delivery_location as to_place, customer, owner, truck, status,
                   diesel_paise, dealer_paise, owner_paise
            from bal
            order by shipment_date desc, reference_number desc
            limit 5
          ) x) as shipments,
         (select json_agg(x) from (
            select id, customer as name, dealer_paise as amount, reference_number
            from (
              select distinct on (customer) id, customer, dealer_paise, reference_number, shipment_date
              from bal where dealer_paise > 0
              order by customer, dealer_paise desc
            ) d
            order by amount desc
            limit 2
          ) x) as collect,
         (select json_agg(x) from (
            select id, owner as name, owner_paise as amount, reference_number
            from (
              select distinct on (owner) id, owner, owner_paise, reference_number, shipment_date
              from bal where owner_paise > 0
              order by owner, owner_paise desc
            ) o
            order by amount desc
            limit 2
          ) x) as pay`,
      [ctx.orgId],
    );

    const row = (result.rows[0] ?? {}) as unknown as Row;

    return {
      receivedPaise: Number(row.received ?? 0),
      receivedCount: Number(row.received_n ?? 0),
      paidPaise: Number(row.paid ?? 0),
      paidCount: Number(row.paid_n ?? 0),
      receivablePaise: Number(row.receivable ?? 0),
      payablePaise: Number(row.payable ?? 0),
      receivableCustomers: Number(row.receivable_customers ?? 0),
      payableOwners: Number(row.payable_owners ?? 0),
      openShipments: Number(row.open_shipments ?? 0),
      dieselMonthPaise: Number(row.diesel_month ?? 0),
      hasShipments: Boolean(row.has_shipments),
      transactions: list(row.transactions).map((t) => ({
        id: String(t.id),
        date: String(t.date),
        party: String(t.party),
        direction: t.direction === "money_out" ? "money_out" : "money_in",
        amountPaise: Number(t.amount_paise ?? 0),
        reference: t.reference ? String(t.reference) : null,
      })),
      shipments: list(row.shipments).map((s) => ({
        id: String(s.id),
        referenceNumber: String(s.reference_number),
        date: String(s.date),
        from: s.from_place ? String(s.from_place) : null,
        to: s.to_place ? String(s.to_place) : null,
        customer: String(s.customer),
        owner: String(s.owner),
        truck: String(s.truck),
        status: String(s.status),
        dieselPaise: s.diesel_paise == null ? null : Number(s.diesel_paise),
        dealerOutstandingPaise: Number(s.dealer_paise ?? 0),
        ownerOutstandingPaise: Number(s.owner_paise ?? 0),
      })),
      collect: list(row.collect).map((c) => ({
        id: String(c.id),
        name: String(c.name),
        amountPaise: Number(c.amount ?? 0),
        reference: String(c.reference_number ?? ""),
      })),
      pay: list(row.pay).map((c) => ({
        id: String(c.id),
        name: String(c.name),
        amountPaise: Number(c.amount ?? 0),
        reference: String(c.reference_number ?? ""),
      })),
    };
  });
});
