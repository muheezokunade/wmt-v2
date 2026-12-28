-- PAUSE-AFTER-CLOSE (Reviewer, #830 28 Dec 06:48, 07:23 and c727): an admin pauses someone at 23:38 from a day that closed as
-- missed at 23:00. The pause covered the day, but the day stayed missed (streak 0, the note and donation owed, "Yesterday was
-- missed" in the morning) while her notice said "Your streak is safe". A pause made at 22:30 closes the day as paused.
--
-- 1. A pause approved now (private.apply_pause_request: an admin's own, or a member's request approved late) closes again
--    each day it covers, from its first day to the member's own today, that has already closed as MISSED, through the close
--    that exists (private.close_member_day, as slept-off and Undo do), after waiting for any close of it still running.
--    Only missed days: a day that closed met or perfect is left exactly as it is (result, streak, XP, coins). A partial
--    pause works the same way: the day is worked out again without the paused actions; if it is still missed, what it owes
--    stays as it was, with the same due times and no notice. What it owed goes as "Undo a missed day" has it go
--    (sync_miss_items): open, handed-in and bailed-out items void (a bail-out's coins come back), confirmed ones stay.
--    A buddy who still owed a voice note for it is told as Undo tells them. "I slept off" open on the day doesn't stop it,
--    and her window stays as it is.
--    An open pardon request for a day that is no longer missed is closed as private.expire_pardons closes one: rejected,
--    the 10 coins back once to whoever asked (none if they've gone), its own audit action, and one notice each to the
--    member and whoever asked.
-- 2. The pause taken back the same night as a mistake (end_pause_steps): if today had closed and closing it again without
--    the pause would make it missed, a one-day pause is kept for today (as for past days, wmt_keep_paused): the day stays
--    paused, streak kept, nothing owed. Otherwise it is cancelled as before, and today closes again as it now counts.
-- Undo: scripts/oneoff/2027-01-pause-after-close-undo.sql, which takes back exactly these pieces.

create function pg_temp.pc_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'PAUSE-AFTER-CLOSE: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- Close again the days a pause covers that closed missed, to the member's own today. Returns how many changed.
create function private.pause_closes_again(p_space uuid, p_user uuid, p_from date, p_to date)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  d date;
  v_owed uuid[];
  v_status text;
  pr record;
  v_name text := (select p.first_name from public.profiles p where p.id = p_user);
  v_changed integer := 0;
begin
  for d in select g::date from generate_series(p_from, least(p_to, private.member_date(p_space, p_user)), interval '1 day') g loop
    -- A close of this day still running: wait for it, then read what it wrote (the race test).
    perform private.lock_member_day(p_space, p_user, d);
    continue when not exists (select 1 from public.day_results r
                               where r.space_id = p_space and r.user_id = p_user and r.day = d and r.status = 'missed');
    select coalesce(array_agg(i.id), '{}') into v_owed from public.miss_items i
     where i.space_id = p_space and i.member_id = p_user and i.day = d and i.kind = 'buddy_note' and i.status = 'open';
    v_status := private.close_member_day(p_space, p_user, d)::text;
    continue when v_status is null or v_status = 'missed';
    perform private.tell_days_cleared(p_space, '[]'::jsonb, v_owed, 'pause:' || p_user || ':' || d);
    -- An open pardon for a day that isn't missed any more: closed as expire_pardons closes one.
    for pr in select * from public.pardon_requests where space_id = p_space and member_id = p_user and day = d and status = 'open' for update loop
      update public.pardon_requests set status = 'rejected', decided_at = now() where id = pr.id;
      if pr.requested_by is not null then
        perform private.settle('coin_ledger', p_space, pr.requested_by, 'pardon:' || pr.id || ':paused', 10,
                               'Pardon not needed: your 10 coins back', d);
      end if;
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (p_space, null, 'pardon.closed_by_pause', 'pardon_requests', pr.id, jsonb_build_object('refunded', pr.requested_by is not null));
      perform private.queue_notification(p_space, x.u, 'system', 'No pardon needed',
                left(coalesce(v_name, 'Their') || '''s pause covers ' || to_char(d, 'Dy FMDD Mon') || ', so the day isn''t missed.'
                     || case when x.u = pr.requested_by then ' Your 10 coins are back.' else '' end, 200),
                '/you/grace', 'pardon-paused:' || pr.id || ':' || x.u)
         from (select distinct unnest(array_remove(array[pr.member_id, pr.requested_by], null)) as u) x;
    end loop;
    v_changed := v_changed + 1;
  end loop;
  return v_changed;
end;
$$;
revoke all on function private.pause_closes_again(uuid, uuid, date, date) from public, anon, authenticated;

-- 1. Every approved pause.
select pg_temp.pc_patch('private.apply_pause_request(uuid, date, uuid, text)',
$o$  returning * into r;
  return r;$o$,
$n$  returning * into r;
  perform private.pause_closes_again(r.space_id, r.user_id, p_from, r.end_day);   -- PAUSE-AFTER-CLOSE
  return r;$n$);

-- 2. Taken back the same night as a mistake.
select pg_temp.pc_patch('private.end_pause_steps(uuid, boolean, uuid)',
$o$  if p_mistake and v_same_day then
    update public.pauses set cancelled_at = now() where id = r.pause_id and cancelled_at is null;$o$,
$n$  if p_mistake and v_same_day then
    -- PAUSE-AFTER-CLOSE: today had closed and the pause closed it again. If it would be missed without the pause, a one-day
    -- pause is kept for today, as for past days below: paused, streak kept, nothing owed.
    if exists (select 1 from public.day_results x where x.space_id = r.space_id and x.user_id = r.user_id and x.day = v_today) then
      perform set_config('wmt.pause_kept_until', v_today::text, true);
      update public.pauses set cancelled_at = now() where id = r.pause_id and cancelled_at is null;
      begin
        v_status := private.close_member_day(r.space_id, r.user_id, v_today);
        if v_status is null or v_status::text not in ('met', 'perfect', 'no_tasks', 'free', 'leave') then
          raise exception using errcode = 'P0001', message = 'wmt_keep_paused';   -- undoes today's close
        end if;
      exception when sqlstate 'P0001' then
        if sqlerrm <> 'wmt_keep_paused' then raise; end if;
        insert into public.pauses (space_id, user_id, start_day, end_day) values (r.space_id, r.user_id, v_today, v_today)
        returning id into v_today_pause;
        update public.pause_requests
           set status = 'approved', end_day = v_today, ended_early_on = v_today, ended_from = r.end_day, ended_by = p_by,
               pause_id = v_today_pause, end_counted = 0
         where id = r.id;
        perform set_config('wmt.pause_kept_until', '', true);
        return jsonb_build_object('started', true, 'counted', 0, 'kept', 0);
      end;
      perform set_config('wmt.pause_kept_until', '', true);
    end if;
    update public.pauses set cancelled_at = now() where id = r.pause_id and cancelled_at is null;$n$);
