-- private.payouts_on()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221470000_mt03_owner_payouts.sql

CREATE OR REPLACE FUNCTION private.payouts_on()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.platform_flags where key = 'owner_payouts' and enabled)
$function$;
