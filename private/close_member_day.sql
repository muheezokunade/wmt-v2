-- private.close_member_day(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261209090000_day_engine.sql
--   20261211090000_missed_days.sql
--   20261216090000_grace.sql
--   20270109090000_rewards_engine.sql
--   20270221220000_a01_day_close_sync.sql
--   20270222060000_undo_missed_day.sql
--   20270222167000_rules_first.sql
--   20270222610000_paused_days_add_nothing.sql
--   20270222898000_first_prayers.sql
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION private.close_member_day(p_space uuid, p_user uuid, p_day date)
 RETURNS day_status
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_apart boolean := false;   -- PRAYERS-APART
  pa record;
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
  elsif not private.counts_on(p_space, p_user, p_day) then
    v_status := 'no_tasks';                                  -- RULES-FIRST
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

  -- PRAYERS-APART: from the start date the five prayers stand apart (private.prayers_apart_judge).
  v_apart := private.prayers_apart_on(p_space, p_day) and v_status not in ('free', 'paused', 'leave')
             and private.counts_on(p_space, p_user, p_day);
  if v_apart then
    select * into pa from private.prayers_apart_judge(p_space, p_user, p_day, v_blocked);
    v_status := pa.status::public.day_status;
    v_total := pa.total;
    v_done := pa.done;
    v_pct := pa.pct;
    v_must_missed := pa.must_missed;
  end if;

  -- FIRST-PRAYERS: on the first day the prayers count, unticked prayers can't make the day a missed one.
  if not v_apart and v_status in ('missed', 'met') and not v_blocked and v_total > 0 and private.is_first_prayer_day(p_space, p_user, p_day) then
    select j.status::public.day_status, j.total, j.done, j.pct, j.must_missed into v_status, v_total, v_done, v_pct, v_must_missed
      from private.first_prayers_judge(p_space, p_user, p_day) j;
  end if;

  -- A granted pardon (C6) turns a missed day into a pardoned one.
  if v_status = 'missed' and exists (select 1 from public.pardon_requests
                                      where space_id = p_space and member_id = p_user and day = p_day and status = 'granted') then
    v_status := 'pardoned';
  end if;

  -- UNDO-MISS: so does an admin undoing it.
  if v_status = 'missed' and exists (select 1 from public.missed_day_undos
                                      where space_id = p_space and user_id = p_user and day = p_day) then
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

  -- PRAYERS-APART: the prayers' numbers, for the member alone.
  if v_apart then
    insert into private.day_prayers (space_id, user_id, day, due, done, left_prayers, compulsory)
    values (p_space, p_user, p_day, pa.due, pa.prayers_done, pa.prayers_left, pa.compulsory)
    on conflict (space_id, user_id, day) do update
      set due = excluded.due, done = excluded.done, left_prayers = excluded.left_prayers,
          compulsory = excluded.compulsory, closed_at = now();
  else
    delete from private.day_prayers where space_id = p_space and user_id = p_user and day = p_day;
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
  -- PAUSED-DAYS: a later day of the same pause asks for nothing.
  if v_status <> 'missed' or not private.paused_day_adds_nothing(p_space, p_user, p_day, v_blocked) then
    perform private.sync_miss_items(p_space, p_user, p_day, v_status = 'missed', v_buddy);
  end if;

  perform private.refresh_streak(p_space, p_user);
  return v_status;
end;
$function$;
