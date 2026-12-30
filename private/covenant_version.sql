-- private.covenant_version()
-- Can run it: anon, authenticated, service_role
-- Migrations that create or patch it:
--   20261213090000_onboarding.sql
--   20270222997550_rules_version.sql

CREATE OR REPLACE FUNCTION private.covenant_version()
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ select '2026-12' $function$;

-- private.covenant_version(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261213090000_onboarding.sql
--   20270222997550_rules_version.sql

CREATE OR REPLACE FUNCTION private.covenant_version(p_space uuid, p_user uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when s.prayers_apart_from is not null
               and (private.rules_now() at time zone private.member_time_zone(p_space, p_user))::date + 1 >= s.prayers_apart_from
              then '2027-01' else private.covenant_version() end
    from (select (select x.prayers_apart_from from public.space_settings x where x.space_id = p_space) as prayers_apart_from) s;
$function$;
