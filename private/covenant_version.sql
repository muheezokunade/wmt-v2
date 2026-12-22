-- private.covenant_version()
-- Can run it: anon, authenticated, service_role
-- Migrations that create or patch it:
--   20261213090000_onboarding.sql

CREATE OR REPLACE FUNCTION private.covenant_version()
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ select '2026-12' $function$;
