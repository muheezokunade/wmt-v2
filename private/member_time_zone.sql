-- private.member_time_zone(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261209090000_day_engine.sql
--   20261212090000_free_days_time_zone.sql

CREATE OR REPLACE FUNCTION private.member_time_zone(p_space uuid, p_user uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(
    (select case when s.use_member_time_zone then private.profile_time_zone(p_user) else s.default_time_zone end
       from public.space_settings s where s.space_id = p_space),
    private.profile_time_zone(p_user))
$function$;
