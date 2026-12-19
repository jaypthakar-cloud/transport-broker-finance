-- =============================================================================
-- 0015_optional_payment_fields.sql — a payment may be saved with every box empty.
--
-- 1. A payment no longer needs a trip or a contact. Both columns may be null.
--    A trip-less payment is still a real ledger row; it is counted in its
--    direction and shown in the money list with a "No trip" label.
-- 2. A blank amount is allowed and saved as zero. The old check that refused
--    amount_paise <= 0 becomes "not negative".
-- 3. A new company may add a dealer, a truck owner, a truck or a shipment
--    before it saves the business profile. The brokers row is created on
--    demand by the app, so its owner name and phone may be blank.
--
-- Nothing else changes: a reversal still mirrors its original row, the ledger
-- stays append-only, and an existing row stays valid.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- A payment without a trip or a contact.
-- ---------------------------------------------------------------------------
alter table transactions alter column shipment_id drop not null;
alter table transactions alter column contact_id drop not null;

alter table transactions drop constraint if exists transactions_amount_paise_check;
alter table transactions drop constraint if exists transactions_amount_not_negative;
alter table transactions add constraint transactions_amount_not_negative check (amount_paise >= 0);

-- ---------------------------------------------------------------------------
-- The transaction guard. A payment with no trip skips the shipment checks;
-- a reversal always needs its original row, so it always has a trip.
-- ---------------------------------------------------------------------------
create or replace function app.finance_check_transaction() returns trigger
language plpgsql as $$
declare
  v_shipment shipments;
  v_agreed bigint;
  v_total bigint;
  v_target transactions;
begin
  if new.shipment_id is null then
    if new.kind = 'reversal' then
      raise exception 'A reversal must follow a payment with a trip.' using errcode = '23514';
    end if;
    new.created_by := coalesce(app.current_user_id(), new.created_by);
    return new;
  end if;

  select * into v_shipment
  from shipments
  where id = new.shipment_id and broker_id = new.broker_id
  for update;

  if not found then
    raise exception 'The shipment does not exist for this business.' using errcode = '23503';
  end if;

  -- New money is refused on a cancelled shipment. A reversal must still be
  -- possible, otherwise a wrong payment could never be corrected.
  if v_shipment.status = 'cancelled' and new.kind <> 'reversal' then
    raise exception 'You cannot record a payment on a cancelled shipment.' using errcode = '23514';
  end if;

  if new.direction = 'money_in' then
    if new.contact_id is not null and new.contact_id <> v_shipment.dealer_contact_id then
      raise exception 'Money received must come from the dealer of this shipment.' using errcode = '23514';
    end if;
    v_agreed := v_shipment.dealer_freight_paise;
  else
    if new.contact_id is not null and new.contact_id <> v_shipment.truck_owner_contact_id then
      raise exception 'Money paid must go to the truck owner of this shipment.' using errcode = '23514';
    end if;
    v_agreed := v_shipment.truck_owner_freight_paise;
  end if;

  if new.kind = 'reversal' then
    select * into v_target
    from transactions
    where id = new.reverses_transaction_id and broker_id = new.broker_id;

    if not found then
      raise exception 'The transaction to reverse does not exist.' using errcode = '23503';
    end if;
    if v_target.kind = 'reversal' then
      raise exception 'A reversal cannot itself be reversed. Record a new payment instead.' using errcode = '23514';
    end if;
    if exists (select 1 from transactions r where r.reverses_transaction_id = v_target.id) then
      raise exception 'This transaction has already been reversed.' using errcode = '23514';
    end if;
    if v_target.shipment_id <> new.shipment_id
       or v_target.contact_id <> new.contact_id
       or v_target.direction <> new.direction
       or v_target.amount_paise <> new.amount_paise then
      raise exception 'A reversal must mirror the original transaction exactly.' using errcode = '23514';
    end if;
  else
    select coalesce(sum(t.amount_paise), 0) into v_total
    from transactions t
    where t.shipment_id = new.shipment_id
      and t.direction = new.direction
      and t.kind in ('payment', 'adjustment')
      and not exists (
        select 1 from transactions r where r.reverses_transaction_id = t.id
      );

    if new.kind = 'payment' and v_total + new.amount_paise > v_agreed then
      raise exception
        'This payment exceeds the agreed amount. Agreed: % paise. Already recorded: % paise. This payment: % paise. Use an adjustment with a note if this is intentional.',
        v_agreed, v_total, new.amount_paise
        using errcode = '23514';
    end if;

    if new.kind = 'adjustment' and (new.notes is null or length(btrim(new.notes)) = 0) then
      raise exception 'An adjustment must include a note that explains it.' using errcode = '23514';
    end if;
  end if;

  new.created_by := coalesce(app.current_user_id(), new.created_by);
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- The business profile row may be created before it is filled in.
-- A new company adds people right after signup; the app creates this row with
-- blank values and the profile screen fills it later.
-- ---------------------------------------------------------------------------
alter table brokers alter column owner_name set default '';
alter table brokers alter column phone set default '';
alter table brokers drop constraint if exists brokers_owner_name_check;
alter table brokers drop constraint if exists brokers_phone_check;
