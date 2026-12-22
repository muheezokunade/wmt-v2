-- public.remove_family_member(p_family uuid, p_user uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261205090000_buddy_families.sql

CREATE OR REPLACE FUNCTION public.remove_family_member(p_family uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_space uuid;
  v_tomorrow date := private.member_today(p_user) + 1;
begin
  select space_id into v_space from public.buddy_families where id = p_family;
  if v_space is null then raise exception 'family_not_found'; end if;
  perform private.require_admin(v_space);
  update public.buddy_family_members set left_on = v_tomorrow
   where family_id = p_family and user_id = p_user and left_on is null;
  if not found then raise exception 'not_in_family'; end if;
  update public.buddy_pairs set ended_on = v_tomorrow
   where family_id = p_family and ended_on is null and p_user in (member_a, member_b);
  perform private.family_audit(v_space, 'family.remove_member', p_family, jsonb_build_object('user_id', p_user));
end;
$function$;
