-- One-off (Muheez, 27 Dec: "Please tick" the unticked ones): on 26 December a member's five ticks were switched off again
-- within two minutes, and the day closed as missed. This switches exactly those five back on, keeping the time each was
-- made, and closes the day again the app's own way (private.close_member_day), which clears what the missed day asked for.
-- Names nobody; counts only. The member is given by the md5 of v2's own id. All or nothing: it stops, and changes nothing,
-- unless the day is exactly as described and then counts, with nothing left owed for it.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '4s';
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_user uuid;
  v_day constant date := '2026-12-26';
  v_status public.day_status;
  n integer;
begin
  select m.user_id into strict v_user from public.memberships m
   where m.space_id = v_space and m.status = 'active' and md5(m.user_id::text) = 'eb74992ed07b58f0b5ca8f3470a213f7' for update of m;
  perform private.lock_member_day(v_space, v_user, v_day);
  if not exists (select 1 from public.day_results where space_id = v_space and user_id = v_user and day = v_day
                                                   and status = 'missed' and not blocked and tasks_done = 6 and tasks_total = 13) then
    raise exception 'the day is not as described: nothing changed'; end if;
  select count(*) into n from public.task_days k join private.tasks_on(v_space, v_user, v_day) t on t.id = k.task_id
   where k.owner_id = v_user and k.day = v_day and not k.done;
  if n <> 5 then raise exception 'not five switched off: nothing changed'; end if;

  -- The day is locked, so it's opened for this step alone. The month is one nobody uses: "I slept off" isn't spent.
  insert into public.slept_off_uses (space_id, user_id, day, month, used_at, open_until)
  values (v_space, v_user, v_day, date '1900-01-01', private.rules_now() - interval '1 minute', private.rules_now() + interval '1 hour');
  update public.task_days k set done = true, mutation_id = gen_random_uuid()
   where k.owner_id = v_user and k.space_id = v_space and k.day = v_day and not k.done
     and k.task_id in (select t.id from private.tasks_on(v_space, v_user, v_day) t);
  get diagnostics n = row_count;
  if n <> 5 then raise exception 'not five ticked: nothing changed'; end if;
  delete from public.slept_off_uses where space_id = v_space and user_id = v_user and day = v_day and month = date '1900-01-01';

  v_status := private.close_member_day(v_space, v_user, v_day);
  if v_status is null or v_status not in ('met', 'perfect') then
    raise exception 'the day would still not count: nothing changed'; end if;
  if exists (select 1 from public.miss_items where space_id = v_space and member_id = v_user and day = v_day
                                               and status in ('open', 'submitted', 'bailed_out')) then
    raise exception 'something is still owed for the day: nothing changed'; end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, null, 'day.ticked_for_member', 'day_results', v_user,
          jsonb_build_object('day', v_day, 'ticks', n, 'reason', 'Asked by the owner, 27 Dec'));
  raise notice 'DONE: 5 ticks put back, 1 day counted';
end;
$$;
commit;
