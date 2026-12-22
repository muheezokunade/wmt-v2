-- private.payments_feature_guard()
-- Can run it: only other database functions
-- Trigger: payments_feature_guard on payments
-- Migrations that create or patch it:
--   20270221128000_f13_feature_flags.sql

CREATE OR REPLACE FUNCTION private.payments_feature_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.status = 'pending' and new.payment_method_id is null and not coalesce(new.recorded_manually, false)
     and not public.feature_enabled('payments_checkout', new.space_id) then
    perform private.feature_refuse('payments_checkout');
  end if;
  return new;
end $function$;
