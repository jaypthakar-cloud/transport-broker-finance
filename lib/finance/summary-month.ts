/** Numbers and trips for the current-month summary download. */

import { withUserContext } from "@/lib/db/connection";
import type { AppContext } from "@/lib/auth/context";
import { dateOnlyRequired } from "@/lib/db/map";
import type { ReturnLoad, ShipmentStatus } from "./types";
import type { MonthSummaryCsv, TripExportRow } from "./export-format";

export interface MonthSummaryData extends MonthSummaryCsv {
  monthLabel: string;
}

export async function monthSummaryData(ctx: AppContext): Promise<MonthSummaryData> {
  return withUserContext(ctx.userId, async (sql) => {
    const totalsResult = await sql.query<{
      money_in: string;
      money_out: string;
      receivable: string;
      payable: string;
      diesel: string;
    }>(
      `with bal as (
         select s.id,
                b.dealer_outstanding_paise as dealer_paise,
                b.truck_owner_outstanding_paise as owner_paise
         from shipments s
         cross join lateral app.shipment_balance(s.id) b
         where s.broker_id = $1 and s.status <> 'cancelled'
       ),
       valid as (
         select t.direction, t.amount_paise
         from transactions t
         where t.broker_id = $1
           and t.kind in ('payment', 'adjustment')
           and t.payment_date >= date_trunc('month', current_date)
           and not exists (select 1 from transactions r where r.reverses_transaction_id = t.id)
       )
       select
         (select coalesce(sum(amount_paise), 0) from valid where direction = 'money_in') as money_in,
         (select coalesce(sum(amount_paise), 0) from valid where direction = 'money_out') as money_out,
         (select coalesce(sum(dealer_paise), 0) from bal where dealer_paise > 0) as receivable,
         (select coalesce(sum(owner_paise), 0) from bal where owner_paise > 0) as payable,
         (select coalesce(sum(s.diesel_paise), 0) from shipments s
           where s.broker_id = $1
             and s.diesel_paise is not null
             and (s.shipment_date >= date_trunc('month', current_date)
                  or s.created_at >= date_trunc('month', current_date))) as diesel`,
      [ctx.orgId],
    );
    const totals = totalsResult.rows[0];
    const moneyInPaise = Number(totals?.money_in ?? 0);
    const moneyOutPaise = Number(totals?.money_out ?? 0);
    const receivablePaise = Number(totals?.receivable ?? 0);
    const payablePaise = Number(totals?.payable ?? 0);

    const tripsResult = await sql.query<Record<string, unknown>>(
      `select s.id, s.reference_number, s.shipment_date, s.status, s.return_load,
              s.goods_description, s.loading_location, s.delivery_location,
              s.dealer_freight_paise, s.truck_owner_freight_paise, s.diesel_paise,
              d.name as dealer_name, o.name as truck_owner_name,
              tr.registration_number as truck_registration
       from shipments s
       join contacts d on d.id = s.dealer_contact_id and d.broker_id = s.broker_id
       join contacts o on o.id = s.truck_owner_contact_id and o.broker_id = s.broker_id
       join trucks tr on tr.id = s.truck_id and tr.broker_id = s.broker_id
       where s.broker_id = $1
         and (s.shipment_date >= date_trunc('month', current_date)
              or s.created_at >= date_trunc('month', current_date))
       order by s.shipment_date desc, s.created_at desc, s.id`,
      [ctx.orgId],
    );

    const trips: TripExportRow[] = tripsResult.rows.map((row) => ({
      referenceNumber: String(row.reference_number),
      shipmentDate: dateOnlyRequired(row.shipment_date),
      dealerName: String(row.dealer_name),
      truckOwnerName: String(row.truck_owner_name),
      truckRegistration: String(row.truck_registration),
      goodsDescription: row.goods_description ? String(row.goods_description) : null,
      loadingLocation: row.loading_location ? String(row.loading_location) : null,
      deliveryLocation: row.delivery_location ? String(row.delivery_location) : null,
      dealerFreightPaise: Number(row.dealer_freight_paise ?? 0),
      truckOwnerFreightPaise: Number(row.truck_owner_freight_paise ?? 0),
      dieselPaise: row.diesel_paise == null ? null : Number(row.diesel_paise),
      status: String(row.status) as ShipmentStatus,
      returnLoad: (row.return_load ? String(row.return_load) : null) as ReturnLoad | null,
    }));

    return {
      monthLabel: "",
      moneyInPaise,
      moneyOutPaise,
      receivablePaise,
      payablePaise,
      netPaise: receivablePaise - payablePaise,
      dieselPaise: Number(totals?.diesel ?? 0),
      trips,
    };
  });
}
