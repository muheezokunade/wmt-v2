-- private.space_today(p_space uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261212090000_free_days_time_zone.sql

CREATE OR REPLACE FUNCTION private.space_today(p_space uuid)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (private.rules_now() at time zone coalesce(
            (select default_time_zone from public.space_settings where space_id = p_space), 'Africa/Lagos'))::date
$function$;
