-- private.member_today(p_user uuid)
-- Can run it: authenticated
-- Migrations that create or patch it:
--   20261205090000_buddy_families.sql
--   20261206090000_goals.sql
--   20261212090000_free_days_time_zone.sql

CREATE OR REPLACE FUNCTION private.member_today(p_user uuid DEFAULT private.current_user_id())
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (private.rules_now() at time zone private.profile_time_zone(p_user))::date
$function$;
