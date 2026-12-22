-- private.is_valid_time_zone(tz text)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20261201130000_spaces_core.sql

CREATE OR REPLACE FUNCTION private.is_valid_time_zone(tz text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select exists (select 1 from pg_catalog.pg_timezone_names where name = tz)
$function$;
