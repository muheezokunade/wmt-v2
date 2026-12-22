-- private.lock_at(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261209090000_day_engine.sql

CREATE OR REPLACE FUNCTION private.lock_at(p_space uuid, p_user uuid, p_day date)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select ((p_day + case when s.lock_time <= time '02:00' then 1 else 0 end) + s.lock_time)
           at time zone private.member_time_zone(p_space, p_user)
    from (select coalesce((select lock_time from public.space_settings where space_id = p_space), time '23:00') as lock_time) s
$function$;
