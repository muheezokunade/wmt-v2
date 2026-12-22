-- private.goal_window_open(p_month date, p_user uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20261206090000_goals.sql
--   20261212090000_free_days_time_zone.sql

CREATE OR REPLACE FUNCTION private.goal_window_open(p_month date, p_user uuid DEFAULT private.current_user_id())
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with local as (select (private.rules_now() at time zone private.profile_time_zone(p_user)) as ts)
  select ts >= (p_month - 1) + time '12:00' and ts < p_month + time '12:00' from local
$function$;
