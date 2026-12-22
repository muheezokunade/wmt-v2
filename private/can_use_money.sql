-- private.can_use_money(p_space uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20270102090000_money.sql

CREATE OR REPLACE FUNCTION private.can_use_money(p_space uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.is_member(p_space) and exists (
    select 1 from public.space_settings where space_id = p_space and module_money
  )
$function$;
