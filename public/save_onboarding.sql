-- public.save_onboarding(p_space uuid, p_step integer, p_focus text[], p_blockers text[])
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261213090000_onboarding.sql

CREATE OR REPLACE FUNCTION public.save_onboarding(p_space uuid, p_step integer, p_focus text[] DEFAULT NULL::text[], p_blockers text[] DEFAULT NULL::text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null or not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  insert into public.onboarding as o (space_id, user_id, step, focus, blockers)
  values (p_space, v_user, greatest(1, least(p_step, 6)), coalesce(p_focus, '{}'), coalesce(p_blockers, '{}'))
  on conflict (space_id, user_id) do update
    set step = greatest(o.step, excluded.step),
        focus = coalesce(p_focus, o.focus),
        blockers = coalesce(p_blockers, o.blockers);
end;
$function$;
