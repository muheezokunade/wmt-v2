-- private.profile_time_zone(p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261212090000_free_days_time_zone.sql

CREATE OR REPLACE FUNCTION private.profile_time_zone(p_user uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(
    (select case when p.time_zone_next is not null
                      and (private.rules_now() at time zone p.time_zone)::date >= p.time_zone_from
                      and (private.rules_now() at time zone p.time_zone_next)::date >= p.time_zone_from
                 then p.time_zone_next else p.time_zone end
       from public.profiles p where p.id = p_user),
    'Africa/Lagos')
$function$;
