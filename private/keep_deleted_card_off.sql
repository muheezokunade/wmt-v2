-- private.keep_deleted_card_off()
-- Can run it: only other database functions
-- Trigger: payment_methods_keep_deleted_off on payment_methods
-- Migrations that create or patch it:
--   20270222230000_delete_stops_payments.sql

CREATE OR REPLACE FUNCTION private.keep_deleted_card_off()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.disabled_at is null and exists (
    select 1 from public.billing_customers c join public.profiles p on p.id = c.user_id
     where c.id = new.customer_id and p.deletion_requested_at is not null
  ) then
    new.disabled_at := private.rules_now();
  end if;
  return new;
end;
$function$;
