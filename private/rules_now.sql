-- private.rules_now()
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20261206090000_goals.sql

CREATE OR REPLACE FUNCTION private.rules_now()
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(nullif(current_setting('wmt.test_now', true), '')::timestamptz, now())
$function$;
