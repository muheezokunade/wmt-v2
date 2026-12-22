-- private.taraweeh_night(p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270128094000_jumuah_taraweeh.sql

CREATE OR REPLACE FUNCTION private.taraweeh_night(p_day date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from private.ramadan_periods r where p_day between r.starts_on - 1 and r.ends_on - 1)
$function$;
