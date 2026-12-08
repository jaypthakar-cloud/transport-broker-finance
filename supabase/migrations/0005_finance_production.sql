-- =============================================================================
-- 0005_finance_production.sql — production hardening for the finance ledger
--
-- 1. A freight change reconciles payment milestones automatically:
--      * completed milestones are frozen (history preserved);
--      * cancelled milestones are ignored;
--      * open milestones are re-distributed to add up exactly to the new
--        agreed freight. If no milestone is open, the change is refused rather
--        than leaving an inconsistent schedule.
-- 2. Completed milestone amounts cannot be edited.
-- 3. Shipments cannot be deleted. Cancel the shipment instead, so the record
--    stays for audit and outstanding/report queries drop it.
-- 4. A payment can still be reversed after its shipment is cancelled. The
--    previous rule blocked this, which would have left a wrong payment
--    impossible to correct.
--
-- Existing transactions are never rewritten by any of this.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1 + 2. Milestone reconciliation
-- ---------------------------------------------------------------------------
create or replace function app.finance_reconcile_milestones() returns trigger
language plpgsql as $$
declare
  v_side milestone_side;
  v_freight bigint;
  v_completed bigint;
  v_pending_count integer;
  v_pending_pct numeric;
  v_target bigint;
  v_sum bigint;
  v_amount bigint;
  rec record;
begin
  if new.dealer_freight_paise = old.dealer_freight_paise
     and new.truck_owner_freight_paise = old.truck_owner_freight_paise then
    return new;
  end if;

  foreach v_side in array array['dealer_receivable', 'truck_owner_payable']::milestone_side[]
  loop
    v_freight := case
      when v_side = 'dealer_receivable' then new.dealer_freight_paise
      else new.truck_owner_freight_paise
    end;

    select
      coalesce(sum(m.amount_paise) filter (where m.status = 'completed'), 0),
      count(*) filter (where m.status not in ('completed', 'cancelled')),
      coalesce(sum(m.percentage) filter (where m.status not in ('completed', 'cancelled')), 0)
    into v_completed, v_pending_count, v_pending_pct
    from payment_milestones m
    where m.shipment_id = new.id and m.side = v_side;

    if v_pending_count = 0 then
      if v_completed <> v_freight then
        raise exception
          'Cannot change the agreed freight because every milestone on this side is completed or cancelled. Reopen a milestone first.'
          using errcode = '23514';
      end if;
      continue;
    end if;

    v_target := v_freight - v_completed;
    if v_target < 0 then
      raise exception
        'Agreed freight cannot be lower than the amounts already marked completed on this side.'
        using errcode = '23514';
    end if;

    -- Percentages are the agreed split. If none were stored, split equally.
    if v_pending_pct <= 0 then
      v_pending_pct := v_pending_count;
    end if;

    v_sum := 0;
    for rec in
      select
        m.id,
        coalesce(m.percentage, 0) as pct,
        count(*) over () as cnt,
        row_number() over (order by m.sequence, m.id) as rn
      from payment_milestones m
      where m.shipment_id = new.id
        and m.side = v_side
        and m.status not in ('completed', 'cancelled')
    loop
      if rec.rn < rec.cnt then
        if v_pending_pct = v_pending_count then
          v_amount := round(v_target::numeric / rec.cnt)::bigint;
        else
          v_amount := round(v_target::numeric * rec.pct / v_pending_pct)::bigint;
        end if;
      else
        -- The last open milestone takes the remainder, so the side is exact.
        v_amount := v_target - v_sum;
      end if;
      if v_amount < 0 then
        v_amount := 0;
      end if;

      update payment_milestones set amount_paise = v_amount where id = rec.id;
      v_sum := v_sum + v_amount;
    end loop;
  end loop;

  return new;
end $$;

drop trigger if exists finance_reconcile_milestones on shipments;
create trigger finance_reconcile_milestones
  after update of dealer_freight_paise, truck_owner_freight_paise on shipments
  for each row execute function app.finance_reconcile_milestones();

create or replace function app.finance_guard_milestone() returns trigger
language plpgsql as $$
begin
  if old.status = 'completed' and new.amount_paise <> old.amount_paise then
    raise exception 'The amount of a completed milestone cannot be changed.'
      using errcode = '23514';
  end if;

  if new.status = 'completed' and new.completed_at is null then
    new.completed_at := now();
  end if;

  return new;
end $$;

drop trigger if exists finance_guard_milestone on payment_milestones;
create trigger finance_guard_milestone before update on payment_milestones
  for each row execute function app.finance_guard_milestone();

-- ---------------------------------------------------------------------------
-- 3. No hard delete of shipments
-- ---------------------------------------------------------------------------
create or replace function app.finance_block_shipment_delete() returns trigger
language plpgsql as $$
begin
  raise exception
    'Shipments cannot be deleted. Cancel the shipment instead so its history stays for audit.'
    using errcode = '42501';
end $$;

drop trigger if exists finance_block_shipment_delete on shipments;
create trigger finance_block_shipment_delete before delete on shipments
  for each row execute function app.finance_block_shipment_delete();

drop policy if exists shipments_delete on shipments;
revoke delete on shipments from authenticated;

-- ---------------------------------------------------------------------------
-- 4. Reversal allowed on a cancelled shipment; everything else unchanged
-- ---------------------------------------------------------------------------
create or replace function app.finance_check_transaction() returns trigger
language plpgsql as $$
declare
  v_shipment shipments;
  v_agreed bigint;
  v_total bigint;
  v_target transactions;
begin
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
    if new.contact_id <> v_shipment.dealer_contact_id then
      raise exception 'Money received must come from the dealer of this shipment.' using errcode = '23514';
    end if;
    v_agreed := v_shipment.dealer_freight_paise;
  else
    if new.contact_id <> v_shipment.truck_owner_contact_id then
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

drop trigger if exists finance_check_transaction on transactions;
create trigger finance_check_transaction before insert on transactions
  for each row execute function app.finance_check_transaction();
