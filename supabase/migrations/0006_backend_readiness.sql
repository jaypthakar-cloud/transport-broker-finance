-- =============================================================================
-- 0006_backend_readiness.sql — history-preserving guards for frontend handoff
--
-- 1. A truck's owner cannot be changed while any shipment references that
--    truck. Without this, an existing shipment would keep its old truck owner
--    while the truck row pointed at a new one, and the "truck belongs to the
--    shipment's owner" rule (0003/0004) would silently stop being true.
--    The restriction is deliberately the safest one: history is never
--    rewritten. Create a new truck for the new owner instead.
--
-- 2. Milestone amounts on one side can never add up to more than the agreed
--    freight of that side. The check is deferred to commit, so the freight
--    reconciliation trigger in 0005 can rewrite several milestones inside one
--    statement without tripping it halfway. Completed amounts stay frozen.
--
-- No transaction row is rewritten by this migration.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Truck owner change protection
-- ---------------------------------------------------------------------------
create or replace function app.finance_guard_truck_owner() returns trigger
language plpgsql as $$
begin
  if new.owner_contact_id <> old.owner_contact_id
     and exists (select 1 from shipments s where s.truck_id = new.id) then
    raise exception
      'This truck is used by a shipment, so its owner cannot be changed. Keep the truck with its owner, or create a second truck for the new owner.'
      using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists finance_guard_truck_owner on trucks;
create trigger finance_guard_truck_owner before update of owner_contact_id on trucks
  for each row execute function app.finance_guard_truck_owner();

-- ---------------------------------------------------------------------------
-- 2. Milestone totals cannot exceed the agreed freight (checked at commit)
-- ---------------------------------------------------------------------------
create or replace function app.finance_check_milestone_total() returns trigger
language plpgsql as $$
declare
  v_shipment uuid;
  v_side milestone_side;
  v_row_id uuid;
  v_status milestone_status;
  v_amount bigint;
  v_freight bigint;
  v_total bigint;
begin
  -- NEW is not assigned on DELETE and OLD is not assigned on INSERT.
  -- Read each field from the record that exists for this operation.
  if tg_op = 'DELETE' then
    v_shipment := old.shipment_id;
    v_side := old.side;
    v_row_id := old.id;
    v_status := old.status;
    v_amount := old.amount_paise;
  else
    v_shipment := new.shipment_id;
    v_side := new.side;
    v_row_id := new.id;
    v_status := new.status;
    v_amount := new.amount_paise;
  end if;

  -- A cascading delete can reach this deferred check after the shipment row
  -- is already gone. There is then nothing left to validate.
  select case
           when v_side = 'dealer_receivable' then s.dealer_freight_paise
           else s.truck_owner_freight_paise
         end
  into v_freight
  from shipments s
  where s.id = v_shipment;

  if v_freight is null then
    return null;
  end if;

  select coalesce(sum(m.amount_paise), 0)
  into v_total
  from payment_milestones m
  where m.shipment_id = v_shipment
    and m.side = v_side
    and m.status <> 'cancelled'
    and (tg_op = 'DELETE' or m.id <> v_row_id);

  if tg_op <> 'DELETE' and v_status <> 'cancelled' then
    v_total := v_total + v_amount;
  end if;

  if v_total > v_freight then
    raise exception
      'Milestone amounts cannot add up to more than the agreed freight for this side (max % paise). Adjust the schedule before saving.',
      v_freight
      using errcode = '23514';
  end if;

  return null;
end $$;

drop trigger if exists finance_check_milestone_total on payment_milestones;
create constraint trigger finance_check_milestone_total
  after insert or update or delete on payment_milestones
  deferrable initially deferred
  for each row execute function app.finance_check_milestone_total();
