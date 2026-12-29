-- ENDED-NEXT-MORNING (Reviewer, #830 29 Dec 21:35, 5): "Your 10 days have ended" came at 23:15, after the last free day's
-- lock. It now comes the next morning at 5:30, with the first notices of the day, on the member's own clock.
--
--   * Only the notice moves. The free days still end at the lock, the five days to pay start and end when they did, and the
--     amount, the deadline and the words are the same.
--   * It is queued at the lock as before, with send_after set to the morning: the push, the bell and the Notifications page
--     all go by send_after. "The morning" is the first 5:30 after the free days end, so a lock at 2am is told that same
--     morning. Later than that (the job was late), it goes at once. A group's quiet hours still hold it back.
--   * Someone who pays before the morning (or is given more time, made free, or leaves) is never told to pay: the waiting
--     notice goes when the fee stops being due. One already sent stays.
--   * Changes private.trial_payments() only, as 20270222996000 left it. private.queue_due_notifications() isn't touched.
--   * Undo: docs/runbooks/undo-ended-next-morning.sql.

create function private.first_morning_after(p_space uuid, p_user uuid, p_after timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  with l as (select p_after at time zone z.tz as local, z.tz from (select private.member_time_zone(p_space, p_user) as tz) z)
  select private.after_quiet_hours(p_space, p_user, greatest(private.rules_now(),
           (l.local::date + case when l.local::time < time '05:30' then 0 else 1 end + time '05:30') at time zone l.tz))
    from l
$$;
revoke all on function private.first_morning_after(uuid, uuid, timestamptz) from public, anon, authenticated;

create function private.drop_waiting_ended_notice()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.notifications n
   where n.space_id = new.space_id and n.user_id = new.user_id and n.dedupe_key = 'trial-ended:' || new.id
     and n.push_status in ('queued', 'off') and n.send_after > private.rules_now();
  return null;
end $$;
revoke all on function private.drop_waiting_ended_notice() from public, anon, authenticated;

create trigger subscriptions_drop_ended_notice
  after update on public.subscriptions
  for each row when (old.status = 'past_due' and new.status <> 'past_due')
  execute function private.drop_waiting_ended_notice();

do $$
declare
  v_old text := pg_get_functiondef('private.trial_payments()'::regprocedure);
  v_from constant text := $o$ else ' and keep ticking.' end, '/you/membership', 'trial-ended:' || s.id, true);
$o$;
begin
  if (length(v_old) - length(replace(v_old, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'ENDED-NEXT-MORNING: private.trial_payments() has changed; look at it again';
  end if;
  execute replace(v_old, v_from, v_from || $n$      update public.notifications n set send_after = private.first_morning_after(s.space_id, s.user_id, s.trial_ends_at)   -- ENDED-NEXT-MORNING
       where n.space_id = s.space_id and n.user_id = s.user_id and n.dedupe_key = 'trial-ended:' || s.id;
$n$);
end $$;
