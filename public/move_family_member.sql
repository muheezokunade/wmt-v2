-- public.move_family_member(p_user uuid, p_to uuid, p_reason text, p_keep_pair boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261219090000_admin_members.sql
--   20270222390000_family_turns.sql
--   20270222920000_solo.sql

CREATE OR REPLACE FUNCTION public.move_family_member(p_user uuid, p_to uuid, p_reason text, p_keep_pair boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_space uuid;
  v_from uuid;
  v_tomorrow date := private.member_today(p_user) + 1;
begin
  select space_id into v_space from public.buddy_families where id = p_to and archived_at is null;
  if v_space is null then raise exception 'family_not_found' using errcode = 'P0001'; end if;
  perform private.require_admin(v_space);
  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_to, 0));
  perform pg_advisory_xact_lock(hashtextextended('buddy-pairs:' || v_space, 0));
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_needed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.memberships where space_id = v_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  select family_id into v_from from public.buddy_family_members
   where space_id = v_space and user_id = p_user and left_on is null;
  if v_from = p_to then raise exception 'already_in_that_family' using errcode = 'P0001'; end if;
  if (select count(*) from public.buddy_family_members where family_id = p_to and left_on is null) >= 10 then
    raise exception 'family_full' using errcode = 'P0001';
  end if;

  if v_from is not null then
    -- A move made earlier today hasn't started yet: undo it rather than end it.
    delete from public.buddy_family_members
     where space_id = v_space and user_id = p_user and left_on is null and joined_on >= v_tomorrow;
    update public.buddy_family_members set left_on = v_tomorrow
     where space_id = v_space and user_id = p_user and left_on is null;
  end if;
  -- SOLO: support links are a family's and end. The buddy pair, wherever it is (in the old family, across families, or a
  -- solo member's), ends from tomorrow unless the admin keeps it; a kept one takes the family both now share, or none.
  delete from public.buddy_pairs
   where space_id = v_space and ended_on is null and started_on >= v_tomorrow and p_user in (member_a, member_b)
     and (kind = 'support' or not p_keep_pair);
  update public.buddy_pairs set ended_on = v_tomorrow
   where space_id = v_space and ended_on is null and p_user in (member_a, member_b) and (kind = 'support' or not p_keep_pair);

  insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
  values (v_space, p_to, p_user, v_tomorrow);
  if p_keep_pair then perform private.settle_buddy_pair(v_space, p_user); end if;
  -- SOLO: joining a family ends solo.
  update public.memberships set solo_since = null where space_id = v_space and user_id = p_user and solo_since is not null;
  perform private.family_audit(v_space, 'family.move_member', p_to,
    jsonb_build_object('user_id', p_user, 'from', v_from, 'to', p_to, 'reason', btrim(p_reason), 'kept_pair', p_keep_pair));
end;
$function$;
