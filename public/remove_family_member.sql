-- public.remove_family_member(p_family uuid, p_user uuid, p_keep_pair boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261205090000_buddy_families.sql
--   20270222920000_solo.sql

CREATE OR REPLACE FUNCTION public.remove_family_member(p_family uuid, p_user uuid, p_keep_pair boolean DEFAULT false)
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
  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_family, 0));
  perform pg_advisory_xact_lock(hashtextextended('buddy-pairs:' || v_space, 0));
  update public.buddy_family_members set left_on = v_tomorrow
   where family_id = p_family and user_id = p_user and left_on is null;
  if not found then raise exception 'not_in_family'; end if;
  -- SOLO: as for a move. Support links end; the buddy pair, wherever it is, ends unless kept; kept, it has no family now.
  delete from public.buddy_pairs
   where space_id = v_space and ended_on is null and started_on >= v_tomorrow and p_user in (member_a, member_b)
     and (kind = 'support' or not p_keep_pair);
  update public.buddy_pairs set ended_on = v_tomorrow
   where space_id = v_space and ended_on is null and p_user in (member_a, member_b) and (kind = 'support' or not p_keep_pair);
  if p_keep_pair then perform private.settle_buddy_pair(v_space, p_user); end if;
  perform private.family_audit(v_space, 'family.remove_member', p_family, jsonb_build_object('user_id', p_user, 'kept_pair', p_keep_pair));
end;
$function$;
