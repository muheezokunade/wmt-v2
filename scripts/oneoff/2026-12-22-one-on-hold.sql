-- One-off (Muheez, 22 Dec), run only after his yes in chat: one member is put on hold from today until DEACTIVATE (#723)
-- is live: out of the family from today, and paused to 31 December, so nothing counts, is owed or is charged. The app's
-- own pause rule moves the paid days on. Names nobody. It stops, and changes nothing, unless it finds exactly one.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_user uuid;
  v_today date;
  v_pause uuid;
begin
  select user_id into strict v_user from public.memberships where space_id = v_space and status = 'active' and md5(user_id::text) = '7b449e6249ecd8dcb5e1f1b6526b233e' for update;
  v_today := private.member_today(v_user);
  if v_today <> date '2026-12-22' then raise exception 'not 22 December: nothing changed'; end if;
  if exists (select 1 from public.buddy_pairs where space_id = v_space and v_user in (member_a, member_b) and ended_on is null) then raise exception 'still paired: nothing changed'; end if;
  if exists (select 1 from public.pauses where space_id = v_space and user_id = v_user and cancelled_at is null and end_day >= v_today) then raise exception 'already paused: nothing changed'; end if;
  update public.buddy_family_members set left_on = v_today where space_id = v_space and user_id = v_user and left_on is null and joined_on < v_today;
  if not found then raise exception 'not in a family: nothing changed'; end if;
  insert into public.pauses (space_id, user_id, start_day, end_day) values (v_space, v_user, v_today, date '2026-12-31') returning id into v_pause;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, null, 'membership.on_hold', 'pauses', v_pause, jsonb_build_object('why', 'Owner''s decision, 22 Dec: on hold until deactivate is live'));
  raise notice '1 member on hold from today to 31 December';
end $$;
commit;
