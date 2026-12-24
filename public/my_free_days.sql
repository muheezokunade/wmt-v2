-- public.my_free_days(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222255000_free_days.sql

CREATE OR REPLACE FUNCTION public.my_free_days(p_space uuid)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select private.newcomer_free_until(p_space, private.current_user_id()) $function$;
