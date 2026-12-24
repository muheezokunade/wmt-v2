-- public.closed_by_owner(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222270000_close_group.sql

CREATE OR REPLACE FUNCTION public.closed_by_owner(p_space uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select exists (select 1 from public.spaces s where s.id = p_space and s.status = 'suspended' and s.closed_by_owner and private.is_member(s.id)) $function$;
