-- private.payments_guard()
-- Can run it: only other database functions
-- Trigger: payments_fixed_fields on payments
-- Migrations that create or patch it:
--   20261207090000_payments.sql
--   20261208090000_you_account.sql

CREATE OR REPLACE FUNCTION private.payments_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.amount_kobo <> old.amount_kobo or new.reference <> old.reference
     or (new.user_id is distinct from old.user_id and new.user_id is not null)
     or new.space_id <> old.space_id or new.currency <> old.currency then
    raise exception 'payment_fields_are_fixed' using errcode = '42501';
  end if;
  return new;
end;
$function$;
