-- private.refund_over()
-- Can run it: only other database functions
-- Trigger: refund_over on subscriptions
-- Migrations that create or patch it:
--   20270222640000_refund_told.sql

CREATE OR REPLACE FUNCTION private.refund_over()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  new.refunded_kobo := null;
  return new;
end;
$function$;
