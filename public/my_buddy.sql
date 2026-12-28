-- public.my_buddy(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222920000_solo.sql

CREATE OR REPLACE FUNCTION public.my_buddy(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'solo', coalesce((select m.solo_since is not null from public.memberships m where m.space_id = p_space and m.user_id = v_user), false),
    'buddy', private.buddy_card(p_space, v_user));
end;
$function$;
