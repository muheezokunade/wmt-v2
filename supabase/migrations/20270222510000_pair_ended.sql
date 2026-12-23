-- PAIR-ENDED (#27, Muheez's yes 23 Dec): when an admin corrects Brother or Sister and that ends a buddy pair, nobody was told. Now
-- both are, in the words they get when a pair ends because the other is away. 440000 tells them when there's a new buddy.
-- The rest of the function is as it was.
CREATE OR REPLACE FUNCTION public.set_member_gender(p_space uuid, p_user uuid, p_gender text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_old text;
  v_today date := private.member_today(p_user);
  v_pair record;
  v_ended integer := 0;
  v_one uuid;
begin
  if not private.has_role(p_space, '{owner,admin}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  if p_gender not in ('brother', 'sister') then
    raise exception 'invalid_gender' using errcode = '22023';
  end if;
  select gender into v_old from public.profiles where id = p_user;
  if v_old is not distinct from p_gender then
    return 0;
  end if;

  -- F19-R4: the change ends buddy pairs that no longer match, in every Space the member is in, because
  -- gender is on the profile. An owner or admin of this Space may do that only where they are also an
  -- owner or admin; otherwise refuse before changing anything, so one Space's admin can't break up
  -- another Space's pairs or write that Space's audit log.
  if exists (
    select 1 from public.buddy_pairs bp
      join public.profiles o on o.id = case when bp.member_a = p_user then bp.member_b else bp.member_a end
     where bp.kind = 'buddy' and p_user in (bp.member_a, bp.member_b)
       and (bp.ended_on is null or bp.ended_on > v_today)
       and o.gender is distinct from p_gender
       and bp.space_id <> p_space
       and not private.has_role(bp.space_id, '{owner,admin}')
  ) then
    raise exception 'buddy_in_other_space' using errcode = 'P0001';
  end if;

  perform set_config('wmt.gender_change', 'on', true);
  update public.profiles set gender = p_gender where id = p_user;
  perform set_config('wmt.gender_change', '', true);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'profile.gender_changed', 'profiles', p_user,
          jsonb_build_object('from', v_old, 'to', p_gender));

  for v_pair in
    select bp.id, bp.space_id, case when bp.member_a = p_user then bp.member_b else bp.member_a end as other
      from public.buddy_pairs bp
      join public.profiles o on o.id = case when bp.member_a = p_user then bp.member_b else bp.member_a end
     where bp.kind = 'buddy' and p_user in (bp.member_a, bp.member_b)
       and (bp.ended_on is null or bp.ended_on > v_today)
       and o.gender is distinct from p_gender
  loop
    update public.buddy_pairs set ended_on = v_today where id = v_pair.id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (v_pair.space_id, private.current_user_id(), 'buddy_pair.ended', 'buddy_pairs', v_pair.id,
            jsonb_build_object('reason', 'gender_changed', 'members', jsonb_build_array(p_user, v_pair.other)));
    -- PAIR-ENDED (Muheez, 23 Dec): both are told, once. Not an admin who made the change. Nothing says why.
    foreach v_one in array array[p_user, v_pair.other] loop
      if v_one is distinct from private.current_user_id() then
        perform private.queue_notification(v_pair.space_id, v_one, 'system', 'Your buddy pair has ended',
          'An admin will pair you again soon, and we''ll tell you when.', '/today', 'pair-ended:' || v_pair.id);
      end if;
    end loop;
    v_ended := v_ended + 1;
  end loop;
  return v_ended;
end;
$function$;
