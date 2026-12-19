-- =============================================================================
-- 0014_optional_contact_phone.sql — a contact may have no phone number.
--
-- 0013 dropped the NOT NULL rule on contacts.phone, but the trigger that
-- normalises the number still refused a blank one. A dealer or a truck owner
-- can now be saved with every box empty.
-- =============================================================================

create or replace function app.finance_contact_normalize() returns trigger
language plpgsql as $$
begin
  new.phone_normalized := app.normalize_phone(new.phone);
  if new.phone_normalized is not null and length(new.phone_normalized) < 6 then
    raise exception 'Enter a valid phone number (at least 6 digits).' using errcode = '23514';
  end if;
  return new;
end $$;
