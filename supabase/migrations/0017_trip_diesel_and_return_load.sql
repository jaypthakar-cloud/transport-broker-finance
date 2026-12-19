-- =============================================================================
-- 0017_trip_diesel_and_return_load.sql — two optional trip fields
--
-- 1. diesel_paise — rupees spent on diesel for this trip, stored in paise.
--    One amount only. Null when the broker leaves it empty.
-- 2. return_load — 'empty' when the truck comes back empty, 'booked' when a
--    return load is booked. Null when the broker leaves it empty.
-- =============================================================================

alter table shipments add column if not exists diesel_paise bigint;
alter table shipments add column if not exists return_load text;

alter table shipments drop constraint if exists shipments_diesel_paise_check;
alter table shipments add constraint shipments_diesel_paise_check
  check (diesel_paise is null or diesel_paise >= 0);

alter table shipments drop constraint if exists shipments_return_load_check;
alter table shipments add constraint shipments_return_load_check
  check (return_load is null or return_load in ('empty', 'booked'));
