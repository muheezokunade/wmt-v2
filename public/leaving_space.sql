-- public.leaving_space(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222260000_leave_group.sql

CREATE OR REPLACE FUNCTION public.leaving_space(p_space uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select private.leaving(p_space, private.current_user_id()) $function$;
