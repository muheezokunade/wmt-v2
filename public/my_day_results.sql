-- public.my_day_results(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION public.my_day_results(p_space uuid)
 RETURNS TABLE(day date, status day_status, pct smallint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select r.day, r.status, r.pct from public.day_results r
   where r.space_id = p_space and r.user_id = private.current_user_id()
$function$;
