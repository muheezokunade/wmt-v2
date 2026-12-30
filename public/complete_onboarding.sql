-- public.complete_onboarding(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261213090000_onboarding.sql
--   20270221125000_a02_family_space.sql
--   20270222997550_rules_version.sql

CREATE OR REPLACE FUNCTION public.complete_onboarding(p_space uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  p public.profiles;
  v_at timestamptz;
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into p from public.profiles where id = v_user;
  if coalesce(btrim(p.first_name), '') = '' then raise exception 'name_needed' using errcode = 'P0001'; end if;
  if p.gender is null then raise exception 'gender_needed' using errcode = 'P0001'; end if;
  if p.adult_confirmed_at is null then raise exception 'adult_needed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.covenant_acceptances
                  where space_id = p_space and user_id = v_user) then   -- PRAYERS-APART: any version of these rules
    raise exception 'covenant_needed' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = v_user and status = 'active' and family_visibility_at is not null) then raise exception 'consent_needed' using errcode = 'P0001'; end if;
  insert into public.onboarding as o (space_id, user_id, step, completed_at)
  values (p_space, v_user, 6, now())
  on conflict (space_id, user_id) do update set step = 6, completed_at = coalesce(o.completed_at, now())
  returning completed_at into v_at;
  return v_at;
end;
$function$;
