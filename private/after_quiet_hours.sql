-- private.after_quiet_hours(p_space uuid, p_user uuid, p_at timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261214090000_notifications.sql
--   20270221119000_f20_quiet_hours.sql

CREATE OR REPLACE FUNCTION private.after_quiet_hours(p_space uuid, p_user uuid, p_at timestamp with time zone)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with z as (select private.member_time_zone(p_space, p_user) as tz),
       q as (select coalesce(ss.quiet_start, time '23:30') as qs, coalesce(ss.quiet_end, time '05:00') as qe
               from (select 1) one left join public.space_settings ss on ss.space_id = p_space),
       l as (select (p_at at time zone z.tz) as local, z.tz, q.qs, q.qe from z, q)
  select case
    when l.qs = l.qe then p_at
    -- A window that crosses midnight, such as 23:30 to 05:00.
    when l.qs > l.qe and l.local::time >= l.qs then ((l.local::date + 1) + l.qe) at time zone l.tz
    when l.qs > l.qe and l.local::time < l.qe then (l.local::date + l.qe) at time zone l.tz
    -- A window inside one day, such as 13:00 to 15:00.
    when l.qs < l.qe and l.local::time >= l.qs and l.local::time < l.qe then (l.local::date + l.qe) at time zone l.tz
    else p_at
  end
  from l
$function$;
