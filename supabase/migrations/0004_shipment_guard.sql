-- =============================================================================
-- 0004_shipment_guard.sql — protect agreed amounts after money has moved
--
-- A shipment's agreed freight may be renegotiated, but it must never fall
-- below the valid money already received (dealer side) or already paid
-- (truck-owner side). The dealer, truck owner and truck cannot be swapped
-- after the first payment either, because existing ledger rows would point at
-- a different party.
--
-- This replaces the validation function from 0003; the trigger stays the same.
-- The checks run under a row lock on the shipment (the UPDATE itself locks the
-- row), and "valid" money excludes reversed transactions.
-- =============================================================================

create or replace function app.finance_validate_shipment() returns trigger
language plpgsql as $$
declare
  v_owner uuid;
  v_received bigint;
  v_paid bigint;
begin
  select t.owner_contact_id into v_owner
  from trucks t
  where t.id = new.truck_id and t.broker_id = new.broker_id;

  if v_owner is null then
    raise exception 'The selected truck does not exist for this business.' using errcode = '23503';
  end if;

  if v_owner <> new.truck_owner_contact_id then
    raise exception 'The selected truck belongs to a different truck owner.' using errcode = '23514';
  end if;

  if new.reference_number is null or length(btrim(new.reference_number)) = 0 then
    new.reference_number := 'SHP-' || to_char(coalesce(new.shipment_date, current_date), 'YYMMDD')
      || '-' || upper(substr(replace(new.id::text, '-', ''), 1, 6));
  end if;

  if tg_op = 'UPDATE' then
    select
      coalesce(sum(t.amount_paise) filter (where t.direction = 'money_in'), 0),
      coalesce(sum(t.amount_paise) filter (where t.direction = 'money_out'), 0)
    into v_received, v_paid
    from transactions t
    where t.shipment_id = new.id
      and t.kind in ('payment', 'adjustment')
      and not exists (select 1 from transactions r where r.reverses_transaction_id = t.id);

    if new.dealer_freight_paise < v_received then
      raise exception 'Agreed dealer freight cannot be reduced below the money already received.'
        using errcode = '23514';
    end if;

    if new.truck_owner_freight_paise < v_paid then
      raise exception 'Agreed truck owner freight cannot be reduced below the money already paid.'
        using errcode = '23514';
    end if;

    if (new.dealer_contact_id <> old.dealer_contact_id
        or new.truck_owner_contact_id <> old.truck_owner_contact_id
        or new.truck_id <> old.truck_id)
       and exists (select 1 from transactions x where x.shipment_id = new.id) then
      raise exception 'The dealer, truck owner and truck cannot be changed after a payment is recorded.'
        using errcode = '23514';
    end if;
  end if;

  new.created_by := coalesce(new.created_by, app.current_user_id());
  return new;
end $$;

drop trigger if exists finance_validate_shipment on shipments;
create trigger finance_validate_shipment before insert or update on shipments
  for each row execute function app.finance_validate_shipment();
