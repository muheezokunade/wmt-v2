-- COME-BACK (Reviewer, #830 28 Dec 23:38; Muheez approved the drawing): the day after a miss, the way back to a streak.
-- Three good days in a row after a miss bring the old streak back, with those days added (12 becomes 15). The missed day
-- stays missed and what it asks is still owed: nothing here touches day_results or miss_items.
--
-- * Worked out from day_results alone, so an undo, a pardon or "I slept off" that changes a day settles it at the next
--   refresh, as the streak does today, and the month's one chance is never "spent" by a day that is no longer missed.
-- * A missed day M is bridged when it is the first missed day of its calendar month whose streak just before it was at
--   least 3, it is on or after the rule's start date (private.rule_dates 'come_back', far ahead until the night it goes
--   live), and its next 3 days that count (met, perfect) all close before another missed day. Days that don't count
--   (leave, free, no_tasks, pardoned, paused) neither help nor break: they wait. A miss during the 3 days ends the old
--   streak. An old streak of 1 or 2 isn't offered: keeping 3 days already makes 3, and the month's chance is kept.
-- * member_stats.streak_from: the first day of the run the streak counts (the day after the last miss that wasn't bridged).
--   Streak milestones (XP, and the certificates that hang off them) are paid once per run: never twice when a streak comes
--   back, and one crossed by the jump is paid that night.
-- * my_day gets 'come_back' for the member's own Today card. Only the member reads it: no admin, family or export view.
-- Undo: scripts/oneoff/2027-01-come-back-undo.sql.

alter table public.member_stats add column streak_from date;

insert into private.rule_dates (rule, starts_at) values ('come_back', timestamptz '2999-01-01 00:00+00');

-- The run, walked oldest first. Returns the streak as it stands, the run's first day, and what the card needs.
create function private.streak_run(p_space uuid, p_user uuid)
returns table (streak integer, streak_from date, pending_missed date, pending_old integer, pending_kept integer, pending_days date[],
               bridged_missed date, bridged_on date, bridged_streak integer, ended_missed date, ended_old integer,
               last_missed date, last_counted date, bridged date[])
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_carry integer;
  v_carry_at date;
  v_from_rule date := (select (r.starts_at at time zone 'Africa/Lagos')::date from private.rule_dates r where r.rule = 'come_back');
  v_run integer := 0;
  v_from date;
  v_used date[] := '{}';   -- months whose one chance was offered
  r record;
begin
  bridged := '{}';
  select m.carried_streak, m.carried_at into v_carry, v_carry_at from public.member_stats m where m.space_id = p_space and m.user_id = p_user;
  if v_carry_at is not null then
    v_run := coalesce(v_carry, 0);
    v_from := v_carry_at - greatest(v_run - 1, 0);
  end if;
  for r in select d.day, d.status from public.day_results d
            where d.space_id = p_space and d.user_id = p_user and (v_carry_at is null or d.day > v_carry_at)
            order by d.day loop
    if r.status = 'missed' then
      last_missed := r.day;
      if pending_missed is not null then
        -- A miss during the 3 days: the old streak has ended.
        ended_missed := r.day; ended_old := pending_old;
        pending_missed := null; pending_old := null; pending_kept := null; pending_days := null;
        v_run := 0; v_from := r.day + 1;
      elsif v_run >= 3 and v_from_rule is not null and r.day >= v_from_rule
            and not date_trunc('month', r.day)::date = any (v_used) then
        v_used := v_used || date_trunc('month', r.day)::date;
        pending_missed := r.day; pending_old := v_run; pending_kept := 0; pending_days := '{}';
      else
        v_run := 0; v_from := r.day + 1;
      end if;
    elsif r.status in ('met', 'perfect') then
      last_counted := r.day;
      if pending_missed is not null then
        pending_kept := pending_kept + 1; pending_days := pending_days || r.day;
        if pending_kept = 3 then
          v_run := pending_old + 3;   -- v_from stays the old run's first day
          bridged_missed := pending_missed; bridged_on := r.day; bridged_streak := v_run; bridged := bridged || pending_missed;
          pending_missed := null; pending_old := null; pending_kept := null; pending_days := null;
        end if;
      else
        v_run := v_run + 1;
        if v_from is null then v_from := r.day; end if;
      end if;
    end if;
  end loop;
  if pending_missed is not null then
    -- Until the 3 days are kept, the streak is what it is today: the good days since the miss.
    streak := pending_kept; streak_from := pending_missed + 1;
  else
    streak := v_run; streak_from := coalesce(v_from, (select min(d.day) from public.day_results d where d.space_id = p_space and d.user_id = p_user));
  end if;
  return next;
end;
$$;
revoke all on function private.streak_run(uuid, uuid) from public, anon, authenticated;

-- The streak: the same one job as before, now through the run, and its first day kept.
create or replace function private.refresh_streak(p_space uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v record;
  v_last date;
begin
  select * into v from private.streak_run(p_space, p_user);
  select max(d.day) into v_last from public.day_results d where d.space_id = p_space and d.user_id = p_user;
  insert into public.member_stats as m (space_id, user_id, streak, best_streak, last_closed_day, streak_from)
  values (p_space, p_user, v.streak, v.streak, v_last, v.streak_from)
  on conflict (space_id, user_id) do update
    set streak = excluded.streak, best_streak = greatest(m.best_streak, excluded.streak),
        last_closed_day = excluded.last_closed_day, streak_from = excluded.streak_from, updated_at = now();
end;
$$;

-- Milestones once per run: a streak that comes back never pays one twice, and one it jumps over is paid that night.
create or replace function private.streak_xp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
  v_from date := coalesce(new.streak_from, coalesce(new.last_closed_day, private.member_date(new.space_id, new.user_id)) - (new.streak - 1));
begin
  foreach n in array array[7, 30, 100, 365] loop
    if new.streak >= n and coalesce(old.streak, 0) < n
       and not exists (select 1 from public.xp_ledger x
                        where x.space_id = new.space_id and x.user_id = new.user_id and x.reason = 'streak_' || n and x.day >= v_from) then
      perform private.award_xp(new.space_id, new.user_id, 'streak_' || n, format('streak-%s:%s', n, v_from), new.last_closed_day);
    end if;
  end loop;
  return null;
end;
$$;

-- For the member's own Today card. Null when there's nothing to show.
--   waiting: missed, waiting (the old streak), kept (0 to 2), kept_days (their dates), yesterday (the miss closed last)
--   start (waiting and missed): one of their own open actions today, never a prayer or one set aside, with its goal's
--     reason when they wrote one: { id, title, why }
--   back:    the 3rd day closed last: streak
--   ended:   a miss during the 3 days closed last: ended (the old streak), best
--   missed:  a miss closed last with no offer (an old streak under 3, the month's one used, or before the start date)
create function private.come_back(p_space uuid, p_user uuid, p_today date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v record;
  v_last date;
  v_start jsonb;
begin
  select * into v from private.streak_run(p_space, p_user);
  select max(d.day) into v_last from public.day_results d where d.space_id = p_space and d.user_id = p_user and d.day < p_today;
  select jsonb_build_object('id', t.id, 'title', t.title, 'why', nullif(btrim(g.why), '')) into v_start
    from private.tasks_on(p_space, p_user, p_today) t join public.goals g on g.id = t.goal_id
   where t.builtin is null
     and not exists (select 1 from public.task_days d where d.task_id = t.id and d.day = p_today and d.done)
   order by t.must desc, g.position, t.created_at, t.id limit 1;
  if v.pending_missed is not null then
    return jsonb_build_object('state', 'waiting', 'missed', v.pending_missed, 'waiting', v.pending_old, 'kept', v.pending_kept,
                              'kept_days', to_jsonb(v.pending_days), 'yesterday', v.pending_missed = v_last, 'start', v_start);
  elsif v.bridged_on is not null and v.bridged_on = v_last then
    return jsonb_build_object('state', 'back', 'missed', v.bridged_missed, 'streak', v.bridged_streak);
  elsif v.last_missed is not null and v.last_missed = v_last then
    if v.ended_missed = v.last_missed then
      return jsonb_build_object('state', 'ended', 'missed', v.last_missed, 'ended', v.ended_old,
                                'best', (select m.best_streak from public.member_stats m where m.space_id = p_space and m.user_id = p_user));
    end if;
    return jsonb_build_object('state', 'missed', 'missed', v.last_missed, 'start', v_start);
  end if;
  return null;
end;
$$;
revoke all on function private.come_back(uuid, uuid, date) from public, anon, authenticated;

-- my_day: one key more. Exactly once, or it stops.
do $$
declare
  v_def text := pg_get_functiondef('public.my_day(uuid)'::regprocedure);
  c_old constant text := E'    ''stats'', v_stats,\n';
begin
  if (length(v_def) - length(replace(v_def, c_old, ''))) / length(c_old) <> 1 then
    raise exception 'COME-BACK: my_day is not as expected; read it before changing it';
  end if;
  execute replace(v_def, c_old, c_old || E'    ''come_back'', private.come_back(p_space, v_user, v_day),   -- COME-BACK\n');
end $$;

-- wrapped: the year's longest run goes over a missed day the streak came back over, as the streak does. Exactly once.
do $$
declare
  v_def text := pg_get_functiondef('public.wrapped(uuid,integer)'::regprocedure);
  c_old constant text := $o$             sum(case when r.status = 'missed' then 1 else 0 end) over (order by r.day) as breaks
        from public.day_results r
$o$;
  c_new constant text := $n$             sum(case when r.status = 'missed' and not r.day = any (b.bridged) then 1 else 0 end) over (order by r.day) as breaks
        from public.day_results r, (select x.bridged from private.streak_run(p_space, v_user) x) b   -- COME-BACK
$n$;
begin
  if (length(v_def) - length(replace(v_def, c_old, ''))) / length(c_old) <> 1 then
    raise exception 'COME-BACK: wrapped is not as expected; read it before changing it';
  end if;
  execute replace(v_def, c_old, c_new);
end $$;

-- Every streak as the new rule reads it. Until the start date nothing is bridged, so nothing changes but streak_from.
do $$ declare r record; begin
  for r in select space_id, user_id from public.member_stats loop perform private.refresh_streak(r.space_id, r.user_id); end loop;
end $$;
