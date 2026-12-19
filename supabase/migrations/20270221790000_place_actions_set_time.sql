-- PLACE-ACTIONS (Reviewer, 19 Dec 07:30): "When do you usually do this?". Moved members' actions all came across as
-- any_time (the old app had no time of day), so Today put every one under "DURING THE DAY". A member now sets an
-- action's time of day herself, from Today or the goal page, and it applies from today.
--
-- The time of day is display only: it orders Today and times reminders. It counts toward nothing (no score, tick,
-- MUST or goal rule reads it), so unlike save_goal's changes it doesn't wait for tomorrow. Only anchor and at_time
-- change, on today's version of her own action and any later version of it (next month's copy). Versions that already
-- ended keep theirs. Built-in prayers keep their prayer times. No guessing: she picks, and "Any time" stays a choice.

create or replace function public.set_action_time(p_task uuid, p_anchor public.time_anchor, p_at_time time default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_task public.tasks;
  v_today date;
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v_task from public.tasks where id = p_task and owner_id = v_user and builtin is null;
  v_today := private.member_today(v_user);
  if v_task.id is null or coalesce(v_task.effective_to, v_today) < v_today then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  if p_anchor = 'at_time' and p_at_time is null then
    raise exception 'time needed' using errcode = '22023';
  end if;

  update public.tasks
     set anchor = p_anchor,
         at_time = case when p_anchor = 'at_time' then p_at_time end
   where owner_id = v_user
     and series_id = v_task.series_id
     and builtin is null
     and coalesce(effective_to, v_today) >= v_today;
  return p_anchor::text;
end;
$$;

revoke execute on function public.set_action_time(uuid, public.time_anchor, time) from public, anon;
grant execute on function public.set_action_time(uuid, public.time_anchor, time) to authenticated;
