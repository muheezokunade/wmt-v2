-- public.set_season_open(p_season text, p_open boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221980000_season_signups.sql

CREATE OR REPLACE FUNCTION public.set_season_open(p_season text, p_open boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.is_platform_operator() then raise exception 'not_allowed' using errcode = '42501'; end if;
  return private.put_season_open(p_season, p_open, private.current_user_id());
end;
$function$;
