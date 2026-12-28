-- One-off (Muheez, 27 Dec, 23:25 and 23:50): one member was meant to be away already, but no pause was ever saved. This
-- undoes their missed 24, 25 and 27 December (the 26th is already pardoned) the app's own way (private.undo_day, what "Undo
-- a missed day" runs: the streak is kept and what the days asked for, theirs and their buddy's, is cancelled), then pauses
-- them from Monday 28 to Thursday 31 December; back on 1 January. The pause takes the same steps as Admin's "Pause"
-- (public.admin_create_pause): the overlap check, the request, private.apply_pause_request (which moves the fee date), the
-- member's notice and the log. Names nobody: the member is given by the md5 of v2's own id.
-- All or nothing. Run on Monday 28 December, before the 11pm lock.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '4s';
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_member uuid;
  v_day date;
  v_batch uuid := gen_random_uuid();
  v_owed uuid[];
  r public.pause_requests;
begin
  select m.user_id into strict v_member from public.memberships m
   where m.space_id = v_space and m.status = 'active' and md5(m.user_id::text) = 'b41c7c9bc1d03a2b5368eaa4ca6a12d5' for update of m;
  if private.member_date(v_space, v_member) <> date '2026-12-28' then raise exception 'it is not Monday 28 December for them: nothing changed'; end if;

  -- 1. The three days.
  select coalesce(array_agg(id), '{}') into v_owed from public.miss_items
   where space_id = v_space and member_id = v_member and owner_id <> v_member and status = 'open'
     and day in ('2026-12-24', '2026-12-25', '2026-12-27');
  foreach v_day in array array[date '2026-12-24', date '2026-12-25', date '2026-12-27'] loop
    perform private.lock_member_day(v_space, v_member, v_day);
    if not exists (select 1 from public.day_results where space_id = v_space and user_id = v_member and day = v_day
                                                     and status = 'missed' and not blocked and tasks_done = 0 and tasks_total = 8)
       or exists (select 1 from public.pardon_requests where space_id = v_space and member_id = v_member and day = v_day and status = 'open') then
      raise exception 'a day is not as described: nothing changed'; end if;
    perform private.undo_day(v_space, v_member, v_day, 'Owner''s decision, 27 Dec: they were away and the pause was never saved', null, v_batch, false);
    if not exists (select 1 from public.day_results where space_id = v_space and user_id = v_member and day = v_day and status = 'pardoned')
       or exists (select 1 from public.miss_items where space_id = v_space and member_id = v_member and day = v_day and status in ('open', 'submitted', 'bailed_out')) then
      raise exception 'a day was not undone: nothing changed'; end if;
  end loop;
  perform private.queue_notification(v_space, v_member, 'system', 'Your missed days were undone',
    'Thu 24, Fri 25 and Sun 27 Dec no longer count as missed. Your streak is kept, and what was owed for them is cancelled.',
    '/today', 'miss-undone:' || v_batch || ':' || v_member, true);
  perform private.queue_notification(v_space, i.owner_id, 'system', 'Voice note cleared for ' || to_char(i.day, 'Dy FMDD Mon'),
    'You no longer owe it. It was for your buddy''s missed day.', '/today', 'miss-undone-note:' || v_batch || ':' || i.owner_id || ':' || i.day)
    from public.miss_items i where i.id = any (v_owed) and i.status = 'void' and i.submitted_at is null;

  -- 2. The pause.
  perform private.lock_pauses(v_space, v_member);
  if private.pause_overlaps(v_space, v_member, '2026-12-28', '2026-12-31') then raise exception 'overlaps a pause: nothing changed'; end if;

  insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, reason)
  values (v_space, v_member, '2026-12-28', '2026-12-31', true, 'Paused by the owner until 1 January')
  returning * into r;
  r := private.apply_pause_request(r.id, '2026-12-28', null, null);
  perform private.queue_notification(v_space, v_member, 'system', 'An admin paused you',
    'Paused ' || private.pause_dates(r.effective_from, r.end_day) || '. Your streak is safe.', '/you/grace/pause', 'pause-decided:' || r.id);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, null, 'pause.created_by_admin', 'pause_requests', r.id,
          jsonb_build_object('member', v_member, 'from', r.effective_from, 'end', r.end_day, 'all_actions', true, 'why', 'Owner''s decision, 27 Dec'));
  if (select count(*) from public.pauses where space_id = v_space and user_id = v_member and cancelled_at is null
        and start_day = '2026-12-28' and end_day = '2026-12-31') <> 1 then raise exception 'the pause was not made: nothing changed'; end if;
  raise notice 'DONE: 3 missed days undone, 1 pause, 28 to 31 December';
end;
$$;
commit;
