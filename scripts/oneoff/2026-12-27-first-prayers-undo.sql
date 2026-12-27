-- One-off (Muheez, 27 Dec): two members' 26 December was the first day their five daily prayers counted. Each did what they
-- set for themselves and none of the prayers, and the day closed as missed. This undoes that one day for both, the app's own
-- way (private.undo_day, what "Undo a missed day" runs): the streak is kept, and what the day asked for is cancelled.
-- Names nobody; counts only. Each member is given by the md5 of v2's own id. All or nothing: it stops, and changes nothing,
-- unless both days are exactly as described.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '4s';
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_user uuid;
  v_day constant date := '2026-12-26';
  v_batch uuid;
  v_owed uuid[];
  w record;
  n integer := 0;
begin
  for w in select * from (values ('29fde4995bc2f59e420032ae5e365faa', 6, 11), ('dde9670995d2d76c28988e4d7200c089', 5, 11)) x (ref, done, total) order by ref loop
    select m.user_id into strict v_user from public.memberships m
     where m.space_id = v_space and m.status = 'active' and md5(m.user_id::text) = w.ref for update of m;
    perform private.lock_member_day(v_space, v_user, v_day);
    if not exists (select 1 from public.day_results where space_id = v_space and user_id = v_user and day = v_day
                                                     and status = 'missed' and not blocked and tasks_done = w.done and tasks_total = w.total)
       or exists (select 1 from public.pardon_requests where space_id = v_space and member_id = v_user and day = v_day and status = 'open')
       or exists (select 1 from private.tasks_on(v_space, v_user, v_day) t join public.task_days k on k.task_id = t.id and k.day = v_day and k.done
                   where t.builtin is not null) then
      raise exception 'a day is not as described: nothing changed'; end if;
    v_batch := gen_random_uuid();
    select coalesce(array_agg(id), '{}') into v_owed from public.miss_items
     where space_id = v_space and member_id = v_user and owner_id <> v_user and day = v_day and status = 'open';
    perform private.undo_day(v_space, v_user, v_day, 'Owner''s decision, 27 Dec: the first day the daily prayers counted for them', null, v_batch, false);
    if not exists (select 1 from public.day_results where space_id = v_space and user_id = v_user and day = v_day and status = 'pardoned')
       or exists (select 1 from public.miss_items where space_id = v_space and member_id = v_user and day = v_day and status in ('open', 'submitted', 'bailed_out')) then
      raise exception 'a day was not undone: nothing changed'; end if;
    -- The same two notices "Undo a missed day" sends: to the member, and to a buddy who still owed a voice note.
    perform private.queue_notification(v_space, v_user, 'system', 'A missed day was undone',
      to_char(v_day, 'Dy FMDD Mon') || ' no longer counts as missed. Your streak is kept, and what was owed for it is cancelled.',
      '/today', 'miss-undone:' || v_batch || ':' || v_user, true);
    perform private.queue_notification(v_space, i.owner_id, 'system', 'Voice note cleared for ' || to_char(v_day, 'Dy FMDD Mon'),
      'You no longer owe it. It was for your buddy''s missed day.', '/today', 'miss-undone-note:' || v_batch || ':' || i.owner_id)
      from public.miss_items i where i.id = any (v_owed) and i.status = 'void' and i.submitted_at is null;
    n := n + 1;
  end loop;
  if n <> 2 then raise exception 'not two days: nothing changed'; end if;
  raise notice 'DONE: 2 missed days undone';
end;
$$;
commit;
