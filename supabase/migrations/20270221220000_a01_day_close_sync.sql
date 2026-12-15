-- A-01: serialize scheduled scoring and legitimate check-in sync for a member's days.
-- The lock is per member, not per member-day (p_day is kept for the callers and ignored): the
-- scheduled close scores a whole backlog in one transaction and holds every lock it takes until it
-- commits. One lock per day ran out of lock memory on staging's restored copy (235 members, about
-- 90 open days each). Per member, a backlog costs one lock per member, and a tick only waits for a
-- close of the same member.
create function private.lock_member_day(p_space uuid, p_user uuid, p_day date)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended(p_space::text || ':' || p_user::text, 911350731));
$$;
revoke execute on function private.lock_member_day(uuid, uuid, date) from public, anon, authenticated;

create or replace function private.close_member_day(p_space uuid, p_user uuid, p_day date)
returns public.day_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.space_settings;
  v_total integer := 0;
  v_done integer := 0;
  v_must_missed boolean := false;
  v_status public.day_status;
  v_pct integer := 0;
  v_old public.day_results;
  v_buddy uuid;
  v_blocked boolean := false;
begin
  if private.rules_now() < private.lock_at(p_space, p_user, p_day) then
    return null;
  end if;
  perform private.lock_member_day(p_space, p_user, p_day);
  select * into s from public.space_settings where space_id = p_space;

  if exists (select 1 from public.free_days where space_id = p_space and day = p_day) then
    v_status := 'free';
  elsif exists (select 1 from public.pauses
                 where space_id = p_space and user_id = p_user and cancelled_at is null and p_day between start_day and end_day) then
    v_status := 'paused';                                    -- DEC-24: nothing counts; the streak is frozen
  elsif exists (select 1 from public.leave_days
                 where space_id = p_space and user_id = p_user and day = p_day and status = 'booked') then
    v_status := 'leave';
  else
    -- DEC-21: a day on which ticking was blocked (something overdue at the lock) is a missed day.
    v_blocked := coalesce(s.blocked_day_is_missed, true)
      and exists (select 1 from private.overdue_items(p_space, p_user, private.lock_at(p_space, p_user, p_day)));
    select count(*), count(*) filter (where d.done), coalesce(bool_or(t.must and not coalesce(d.done, false)), false)
      into v_total, v_done, v_must_missed
      from private.tasks_on(p_space, p_user, p_day) t
      left join public.task_days d on d.task_id = t.id and d.day = p_day;
    if v_total = 0 then
      v_status := case when v_blocked then 'missed' else 'no_tasks' end;
    else
      v_pct := floor(v_done * 100.0 / v_total);
      v_status := case
        when v_blocked then 'missed'
        when v_must_missed and coalesce(s.non_negotiable_miss_is_missed_day, true) then 'missed'
        when v_done = v_total then 'perfect'
        when v_done * 100 >= coalesce(s.daily_standard_pct, 80) * v_total then 'met'
        else 'missed'
      end;
    end if;
  end if;

  -- A granted pardon (C6) turns a missed day into a pardoned one.
  if v_status = 'missed' and exists (select 1 from public.pardon_requests
                                      where space_id = p_space and member_id = p_user and day = p_day and status = 'granted') then
    v_status := 'pardoned';
  end if;

  select * into v_old from public.day_results where space_id = p_space and user_id = p_user and day = p_day;
  insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
  values (p_space, p_user, p_day, v_status, v_total, v_done, v_pct, v_must_missed, v_blocked)
  on conflict (space_id, user_id, day) do update
    set status = excluded.status, tasks_total = excluded.tasks_total, tasks_done = excluded.tasks_done,
        pct = excluded.pct, must_missed = excluded.must_missed, blocked = excluded.blocked, corrected_at = now()
    where (day_results.status, day_results.tasks_total, day_results.tasks_done, day_results.must_missed)
          is distinct from (excluded.status, excluded.tasks_total, excluded.tasks_done, excluded.must_missed);
  if v_old.day is not null and (v_old.status, v_old.tasks_total, v_old.tasks_done, v_old.must_missed)
       is distinct from (v_status, v_total, v_done, v_must_missed) then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, null, 'day.corrected', 'day_results', p_user,
            jsonb_build_object('day', p_day, 'from', v_old.status, 'to', v_status,
                               'done', v_done, 'total', v_total));
  end if;

  -- Coins and XP for the day (+1 / +3 coins; XP from reward_rules; never both).
  perform private.settle('coin_ledger', p_space, p_user, 'day:' || p_day,
    case v_status when 'perfect' then 3 when 'met' then 1 else 0 end, 'Day ' || v_status::text, p_day);
  -- G-03: the day's XP comes from reward_rules (10 / 20 to start). A blocked day is missed, so a
  -- day with something overdue at its lock earns nothing (DEC-13).
  perform private.settle('xp_ledger', p_space, p_user, 'day:' || p_day,
    case v_status when 'perfect' then private.reward_xp(p_space, 'day_perfect')
                  when 'met' then private.reward_xp(p_space, 'day_met') else 0 end, 'Day ' || v_status::text, p_day);

  -- The buddy on record that day gets +1 coin when the member is perfect (C10).
  select case when member_a = p_user then member_b else member_a end into v_buddy
    from public.buddy_pairs
   where space_id = p_space and kind = 'buddy' and p_user in (member_a, member_b)
     and started_on <= p_day and (ended_on is null or p_day < ended_on)
   order by started_on desc limit 1;
  if v_buddy is not null then
    perform private.settle('coin_ledger', p_space, v_buddy, 'buddy:' || p_user || ':' || p_day,
      case when v_status = 'perfect' then 1 else 0 end, 'Your buddy had a perfect day', p_day);
  end if;

  -- The missed-day items the Space asks for (D-05), or none if the day isn't (or is no longer) missed.
  perform private.sync_miss_items(p_space, p_user, p_day, v_status = 'missed', v_buddy);

  perform private.refresh_streak(p_space, p_user);
  return v_status;
end;
$$;

create or replace function public.set_task_done(p_task uuid, p_day date, p_done boolean, p_mutation uuid,
                                     p_ticked_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_task public.tasks;
  v_at timestamptz := least(coalesce(p_ticked_at, private.rules_now()), private.rules_now());
  v_lock_at timestamptz;
  v_total integer;
  v_done integer;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into v_task from public.tasks where id = p_task and owner_id = v_user;
  if v_task.id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  -- C5: while a missed-day item is overdue, ticking is blocked. Judged at the tap: an offline
  -- tick made before anything was overdue still counts when it syncs (DEC-22).
  if exists (select 1 from private.overdue_items(v_task.space_id, v_user, v_at)) then
    raise exception 'ticking_blocked' using errcode = 'P0001';
  end if;
  if not exists (select 1 from private.tasks_on(v_task.space_id, v_user, p_day) t where t.id = p_task)
     and not exists (select 1 from private.bonus_on(v_task.space_id, v_user, p_day) t where t.id = p_task) then
    raise exception 'task_not_on_day' using errcode = 'P0001';
  end if;

  v_lock_at := private.lock_at(v_task.space_id, v_user, p_day);
  perform private.lock_member_day(v_task.space_id, v_user, p_day);
  if not exists (select 1 from public.task_days where mutation_id = p_mutation) then
    insert into public.task_days as d (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
    values (v_task.space_id, p_task, v_user, p_day, p_done, v_at, p_mutation)
    on conflict (task_id, day) do update
      set done = excluded.done, ticked_at = excluded.ticked_at, synced_at = now(), mutation_id = excluded.mutation_id
      where d.ticked_at <= excluded.ticked_at;
    -- Re-evaluate a legitimate offline tick even if the scheduled closer has
    -- not yet produced a visible result. Ignore stale writes and duplicate mutations.
    if found and ((v_at < v_lock_at and private.rules_now() >= v_lock_at)
      or exists (select 1 from public.day_results
                 where space_id = v_task.space_id and user_id = v_user and day = p_day)) then
      perform private.close_member_day(v_task.space_id, v_user, p_day);
    end if;
  end if;

  select count(*), count(*) filter (where d.done) into v_total, v_done
    from private.tasks_on(v_task.space_id, v_user, p_day) t
    left join public.task_days d on d.task_id = t.id and d.day = p_day;
  return jsonb_build_object('day', p_day, 'done', v_done, 'total', v_total,
                            'pct', case when v_total = 0 then 0 else floor(v_done * 100.0 / v_total) end);
end;
$$;
