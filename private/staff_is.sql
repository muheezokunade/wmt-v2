-- private.staff_is(p_user uuid, p_roles text[])
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221470000_mt03_owner_payouts.sql

CREATE OR REPLACE FUNCTION private.staff_is(p_user uuid, p_roles text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.platform_staff where user_id = p_user and role = any (p_roles))
$function$;
