-- public.accept_covenant(p_space uuid, p_shown text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261213090000_onboarding.sql
--   20270222997550_rules_version.sql

CREATE OR REPLACE FUNCTION public.accept_covenant(p_space uuid, p_shown text DEFAULT NULL::text)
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
  if p_shown is not null and p_shown not in ('2026-12', '2027-01') then
    raise exception 'unknown_rules_version' using errcode = '22023';
  end if;
  insert into public.covenant_acceptances (space_id, user_id, version)
  values (p_space, v_user,
          case when p_shown = '2027-01' and private.covenant_version(p_space, v_user) = '2027-01' then '2027-01'
               else private.covenant_version() end)
  on conflict (space_id, user_id, version) do update set version = excluded.version
  returning accepted_at into v_at;
  return v_at;
end;
$function$;
