-- private.is_owner(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222800000_owner_only.sql

CREATE OR REPLACE FUNCTION private.is_owner(p_space uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select private.has_role(p_space, '{owner}') $function$;
