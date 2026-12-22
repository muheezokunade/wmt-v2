-- private.is_platform_staff(p_roles text[])
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20270221470000_mt03_owner_payouts.sql

CREATE OR REPLACE FUNCTION private.is_platform_staff(p_roles text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.mfa_verified() and private.staff_is(private.current_user_id(), p_roles)
$function$;
