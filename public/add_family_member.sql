-- public.add_family_member(p_family uuid, p_user uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261205090000_buddy_families.sql
--   20270222390000_family_turns.sql
--   20270222920000_solo.sql

CREATE OR REPLACE FUNCTION public.add_family_member(p_family uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_space uuid;
begin
  select space_id into v_space from public.buddy_families where id = p_family and archived_at is null;
  if v_space is null then raise exception 'family_not_found'; end if;
  perform private.require_admin(v_space);
  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_family, 0));
  if not exists (select 1 from public.memberships where space_id = v_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member';
  end if;
  if exists (select 1 from public.buddy_family_members where space_id = v_space and user_id = p_user and left_on is null) then
    raise exception 'already_in_a_family';
  end if;
  if (select count(*) from public.buddy_family_members where family_id = p_family and left_on is null) >= 10 then
    raise exception 'family_full';
  end if;
  insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
  values (v_space, p_family, p_user, private.member_today(p_user));
  -- SOLO: the group's pairs are locked before the membership row, in the order set_member_solo takes them (Reviewer,
  -- 25 Dec 19:57): the other way round, two admins on the same member could each wait for the other.
  perform pg_advisory_xact_lock(hashtextextended('buddy-pairs:' || v_space, 0));
  update public.memberships set solo_since = null where space_id = v_space and user_id = p_user and solo_since is not null; -- SOLO
  -- SOLO: Families asks no question here, so a buddy pair is kept, and takes this family if the buddy is in it too.
  perform private.settle_buddy_pair(v_space, p_user);
  perform private.family_audit(v_space, 'family.add_member', p_family, jsonb_build_object('user_id', p_user));
end;
$function$;
