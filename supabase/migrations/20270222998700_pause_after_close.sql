-- PAUSE-AFTER-CLOSE (Reviewer, #830 28 Dec 06:48 and 07:23): an admin pauses someone at 23:38 from a day that closed as
-- missed at 23:00. The pause covered the day, but the day stayed missed (streak 0, the note and donation owed, "Yesterday was
-- missed" in the morning) while her notice said "Your streak is safe". A pause made at 22:30 closes the day as paused.
--
-- 1. A pause approved now (private.apply_pause_request: an admin's own, or a member's request approved late) closes again
--    each day it covers, from its first day to the member's own today, that has already closed as MISSED, through the close
--    that exists (private.close_member_day, as slept-off and Undo do). Only missed days: a day that closed met or perfect is
--    left exactly as it is (result, streak, XP, coins). A partial pause works the same way: the day is worked out again
--    without the paused actions; if it is still missed, what it owes stays as it was, with the same due times and no notice.
--    What it owed goes as "Undo a missed day" has it go (sync_miss_items): open, handed-in and bailed-out items void (a
--    bail-out's coins come back), confirmed ones stay. A buddy who still owed a voice note for it is told as Undo tells them.
--    The status each voided item had is kept (miss_items.voided_from), for 2.
--    Not while "I slept off" holds that day open: her ticks close it again themselves, and 3 closes it when the window ends.
-- 2. The pause taken back the same night as a mistake (end_pause_steps, "It was a mistake") puts the day back as it closed:
--    missed, with each item as it was before the pause (a handed-in note still waits for review), then closed again.
-- 3. The close job, after its own work, closes again a paused day whose slept-off window has just ended and that is still
--    missed.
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

alter table public.miss_items add column voided_from public.miss_item_status;
comment on column public.miss_items.voided_from is
  'PAUSE-AFTER-CLOSE: the status an item had when a pause made after the close voided it, so a pause taken back the same night puts it back.';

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
  v_before jsonb;
  v_status text;
  v_changed integer := 0;
begin
  for d in select g::date from generate_series(p_from, least(p_to, private.member_date(p_space, p_user)), interval '1 day') g loop
    -- A close of this day still running: wait for it, then read what it wrote (the race test).
    perform private.lock_member_day(p_space, p_user, d);
    continue when not exists (select 1 from public.day_results r
                               where r.space_id = p_space and r.user_id = p_user and r.day = d and r.status = 'missed');
    -- "I slept off" holds it open: not under her ticks.
    continue when exists (select 1 from public.slept_off_uses u
                           where u.space_id = p_space and u.user_id = p_user and u.day = d and private.rules_now() < u.open_until);
    select coalesce(array_agg(i.id), '{}') into v_owed from public.miss_items i
     where i.space_id = p_space and i.member_id = p_user and i.day = d and i.kind = 'buddy_note' and i.status = 'open';
    select coalesce(jsonb_object_agg(i.id, i.status), '{}') into v_before from public.miss_items i
     where i.space_id = p_space and i.member_id = p_user and i.day = d and i.status in ('open', 'submitted', 'bailed_out');
    v_status := private.close_member_day(p_space, p_user, d)::text;
    continue when v_status is null or v_status = 'missed';
    update public.miss_items i set voided_from = (v_before ->> i.id::text)::public.miss_item_status
     where i.space_id = p_space and i.member_id = p_user and i.day = d and i.status = 'void' and v_before ? i.id::text;
    perform private.tell_days_cleared(p_space, '[]'::jsonb, v_owed, 'pause:' || p_user || ':' || d);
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
$o$    update public.pause_requests set status = 'cancelled', ended_by = p_by, ended_from = r.end_day, end_counted = 0 where id = r.id;
    return jsonb_build_object('started', true, 'counted', 0, 'kept', 0, 'today_counts', true);$o$,
$n$    update public.pause_requests set status = 'cancelled', ended_by = p_by, ended_from = r.end_day, end_counted = 0 where id = r.id;
    -- PAUSE-AFTER-CLOSE: today had closed and the pause closed it again: back as it closed, each item as it was.
    if exists (select 1 from public.day_results x where x.space_id = r.space_id and x.user_id = r.user_id and x.day = v_today) then
      update public.miss_items set status = voided_from, voided_at = null, voided_from = null
       where space_id = r.space_id and member_id = r.user_id and day = v_today and status = 'void' and voided_from is not null;
      perform private.close_member_day(r.space_id, r.user_id, v_today);
    end if;
    return jsonb_build_object('started', true, 'counted', 0, 'kept', 0, 'today_counts', true);$n$);

-- 3. A slept-off window that has just ended over a paused day.
select pg_temp.pc_patch('private.close_due_days(integer)',
$o$  perform private.prune_day_close_queue(1000);$o$,
$n$  -- PAUSE-AFTER-CLOSE: a paused day that "I slept off" held open, now closed for good.
  perform private.close_member_day(u.space_id, u.user_id, u.day)
     from public.slept_off_uses u
     join public.day_results r on r.space_id = u.space_id and r.user_id = u.user_id and r.day = u.day and r.status = 'missed'
    where u.open_until <= v_now and u.open_until > v_now - interval '30 minutes'
      and exists (select 1 from public.pause_requests q where q.space_id = u.space_id and q.user_id = u.user_id
                     and q.status = 'approved' and u.day between coalesce(q.effective_from, q.start_day) and q.end_day);
  perform private.prune_day_close_queue(1000);$n$);
