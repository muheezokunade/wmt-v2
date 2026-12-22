-- public.give_family_consent(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261213090000_onboarding.sql
--   20270221125000_a02_family_space.sql

CREATE OR REPLACE FUNCTION public.give_family_consent(p_space uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_space uuid := p_space;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if v_space is null then
    -- Only a member of exactly one Space can mean that Space without naming it.
    if (select count(*) from public.memberships where user_id = v_user and status = 'active') <> 1 then
      raise exception 'space_needed' using errcode = 'P0001';
    end if;
    select space_id into v_space from public.memberships where user_id = v_user and status = 'active';
  end if;
  if not private.is_member(v_space) then raise exception 'not_allowed' using errcode = '42501'; end if;

  update public.memberships set family_visibility_at = coalesce(family_visibility_at, now())
   where space_id = v_space and user_id = v_user and status = 'active';
  update public.profiles set family_visibility_at = coalesce(family_visibility_at, now()) where id = v_user;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, v_user, 'consent.family_visibility', 'memberships', v_user, jsonb_build_object('given_at', now()));
end;
$function$;
