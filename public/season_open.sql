-- public.season_open(p_season text)
-- Can run it: anon, authenticated, service_role
-- Migrations that create or patch it:
--   20270221980000_season_signups.sql

CREATE OR REPLACE FUNCTION public.season_open(p_season text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select count(*) = 1
    from public.spaces sp join public.space_settings ss on ss.space_id = sp.id
   where sp.status = 'active' and p_season = any (ss.open_seasons)
$function$;
