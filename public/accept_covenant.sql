-- public.accept_covenant(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261213090000_onboarding.sql

CREATE OR REPLACE FUNCTION public.accept_covenant(p_space uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_at timestamptz;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  insert into public.covenant_acceptances (space_id, user_id, version)
  values (p_space, v_user, private.covenant_version())
  on conflict (space_id, user_id, version) do update set version = excluded.version
  returning accepted_at into v_at;
  return v_at;
end;
$function$;
