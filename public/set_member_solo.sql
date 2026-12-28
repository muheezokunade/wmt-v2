-- public.set_member_solo(p_space uuid, p_user uuid, p_solo boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222920000_solo.sql

CREATE OR REPLACE FUNCTION public.set_member_solo(p_space uuid, p_user uuid, p_solo boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tomorrow date := private.member_today(p_user) + 1;
  v_family uuid;
begin
  perform private.require_admin(p_space);
  -- Locks in one order everywhere: the family's places, then the group's pairs.
  select family_id into v_family from public.buddy_family_members where space_id = p_space and user_id = p_user and left_on is null;
  if v_family is not null then perform pg_advisory_xact_lock(hashtextextended('family-places:' || v_family, 0)); end if;
  perform pg_advisory_xact_lock(hashtextextended('buddy-pairs:' || p_space, 0));
  -- Read again with the locks held (Reviewer, 25 Dec 19:57): another admin may have added or moved them while this waited,
  -- and then the family locked above is not theirs any more. Refused, so the admin looks at where they are now.
  if v_family is distinct from (select family_id from public.buddy_family_members
                                 where space_id = p_space and user_id = p_user and left_on is null) then
    raise exception 'member_changed' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  if p_solo then
    -- A place starting tomorrow is undone; a place now ends tomorrow. Their pairs stay, without a family (support links end).
    delete from public.buddy_family_members where space_id = p_space and user_id = p_user and left_on is null and joined_on >= v_tomorrow;
    update public.buddy_family_members set left_on = v_tomorrow where space_id = p_space and user_id = p_user and left_on is null;
    update public.buddy_pairs set family_id = null
     where space_id = p_space and kind = 'buddy' and ended_on is null and p_user in (member_a, member_b);
    update public.buddy_pairs set ended_on = v_tomorrow
     where space_id = p_space and kind = 'support' and ended_on is null and p_user in (member_a, member_b);
    update public.memberships set solo_since = coalesce(solo_since, v_tomorrow) where space_id = p_space and user_id = p_user;
  else
    update public.memberships set solo_since = null where space_id = p_space and user_id = p_user;
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), case when p_solo then 'member.solo' else 'member.not_solo' end, 'memberships', null,
          jsonb_build_object('user_id', p_user, 'family', v_family));
end;
$function$;
