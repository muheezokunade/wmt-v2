-- D-19 (Dec-43, Muheez, 4 Dec): Jumu'ah on Fridays, Taraweeh in Ramadan.
--
-- Fridays: the built-in Dhuhr is called "Jumu'ah or Dhuhr" for every member on a Friday (the
-- member's own date). It's the same action and the same tick, so streaks and history don't split:
-- only the title tasks_on gives back changes, so Today, tomorrow's plan, the close screen and the
-- reminders all say it, and nothing stored changes.
--
-- Ramadan: Taraweeh after Isha each night, as an optional bonus. It's a built-in action of its own
-- (tasks.builtin = 'taraweeh') that is never in tasks_on, so it never counts toward the day %, the
-- family's %, closing, streaks or reminders, and it is never MUST. my_day lists it under "bonus"
-- on Ramadan nights; set_task_done takes its tick.
--
-- Ramadan dates come from the Hijri calendar (Aladhan's hToG, 1 Ramadan and 1 Shawwal, read on
-- 4 Dec 2026). Taraweeh is prayed on the nights of Ramadan: from the evening before 1 Ramadan to
-- the evening before the last day; the evening before Eid has none. If a local sighting moves a
-- start by a day, an admin corrects the row.

create table private.ramadan_periods (
  hijri_year smallint primary key,
  starts_on date not null, -- 1 Ramadan
  ends_on date not null,   -- the last day of Ramadan (the day before Eid al-Fitr)
  check (ends_on - starts_on between 28 and 29)
);
insert into private.ramadan_periods (hijri_year, starts_on, ends_on) values
  (1448, '2027-02-08', '2027-03-08'),
  (1449, '2028-01-28', '2028-02-25'),
  (1450, '2029-01-16', '2029-02-13'),
  (1451, '2030-01-05', '2030-02-03'),
  (1452, '2030-12-26', '2031-01-23');
alter table private.ramadan_periods enable row level security;
revoke all on private.ramadan_periods from public, anon, authenticated;

-- Is the evening of this date a night of Taraweeh?
create function private.taraweeh_night(p_day date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from private.ramadan_periods r where p_day between r.starts_on - 1 and r.ends_on - 1)
$$;

alter table public.tasks drop constraint tasks_builtin_check;
alter table public.tasks add constraint tasks_builtin_check
  check (builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha', 'taraweeh'));

-- Taraweeh is never MUST (MG-01's "all five prayers" mapping marks every built-in action MUST).
create function private.taraweeh_never_must()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.builtin = 'taraweeh' then new.must := false; end if;
  return new;
end;
$$;
create trigger tasks_taraweeh_never_must before insert or update of must, builtin on public.tasks
  for each row execute function private.taraweeh_never_must();

-- The day's actions: as before (D-14), without Taraweeh, and with Friday's Dhuhr called Jumu'ah.
create or replace function private.tasks_on(p_space uuid, p_user uuid, p_day date)
returns setof public.tasks
language sql
stable
security definer
set search_path = ''
as $$
  select x.*
    from public.tasks t
    left join public.goals g on g.id = t.goal_id
   cross join lateral jsonb_populate_record(t,
           case when t.builtin = 'dhuhr' and extract(isodow from p_day) = 5
                then jsonb_build_object('title', 'Jumu''ah or Dhuhr') else '{}'::jsonb end) x
   where t.space_id = p_space and t.owner_id = p_user
     and t.builtin is distinct from 'taraweeh'
     and (case when t.builtin is not null
               then coalesce((select s.salah_built_in from public.space_settings s where s.space_id = p_space), false)
               else g.month = date_trunc('month', p_day)::date and (g.dropped_from is null or p_day < g.dropped_from)
          end)
     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
     and case t.schedule
           when 'daily' then true
           when 'weekdays' then extract(isodow from p_day) between 1 and 5
           else extract(dow from p_day)::smallint = any (t.days)
         end
$$;

-- The bonus actions of a day: Taraweeh on a Ramadan night, while the Space has built-in salah.
create function private.bonus_on(p_space uuid, p_user uuid, p_day date)
returns setof public.tasks
language sql
stable
security definer
set search_path = ''
as $$
  select t.*
    from public.tasks t
   where t.space_id = p_space and t.owner_id = p_user and t.builtin = 'taraweeh'
     and coalesce((select s.salah_built_in from public.space_settings s where s.space_id = p_space), false)
     and private.taraweeh_night(p_day)
     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
$$;

-- The five prayers and Taraweeh (from tomorrow, their time) if the Space has them and they don't yet.
create or replace function private.ensure_built_in_salah(p_space uuid, p_user uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not coalesce((select salah_built_in from public.space_settings where space_id = p_space), false) then return 0; end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active') then return 0; end if;
  insert into public.tasks (space_id, owner_id, goal_id, builtin, title, schedule, anchor, must, effective_from)
  select p_space, p_user, null, b.key, b.title, 'daily', b.anchor::public.time_anchor, false, private.member_date(p_space, p_user) + 1
    from (values ('fajr', 'Fajr', 'after_fajr'), ('dhuhr', 'Dhuhr', 'after_zuhr'), ('asr', 'Asr', 'after_asr'),
                 ('maghrib', 'Maghrib', 'after_maghrib'), ('isha', 'Isha', 'after_isha'),
                 ('taraweeh', 'Taraweeh', 'after_isha')) as b (key, title, anchor)
   where not exists (select 1 from public.tasks t where t.space_id = p_space and t.owner_id = p_user
                        and t.builtin = b.key and t.effective_to is null);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- Everyone already in a Space that has them gets Taraweeh (from tomorrow).
select private.ensure_built_in_salah(m.space_id, m.user_id)
  from public.memberships m
  join public.space_settings s on s.space_id = m.space_id and s.salah_built_in
 where m.status = 'active';

-- A tick: as before (D-05's block, offline order), and a bonus action can be ticked on its night.
-- The day's count stays the actions of tasks_on only.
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

  if not exists (select 1 from public.task_days where mutation_id = p_mutation) then
    insert into public.task_days as d (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
    values (v_task.space_id, p_task, v_user, p_day, p_done, v_at, p_mutation)
    on conflict (task_id, day) do update
      set done = excluded.done, ticked_at = excluded.ticked_at, synced_at = now(), mutation_id = excluded.mutation_id
      where d.ticked_at <= excluded.ticked_at;
    if exists (select 1 from public.day_results where space_id = v_task.space_id and user_id = v_user and day = p_day) then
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

-- Today's one read, with the night's bonus (Taraweeh) alongside the day's actions.
create or replace function public.my_day(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_tz text;
  v_day date;
  v_lock timestamptz;
  v_standard integer;
  v_next date;
  v_tasks jsonb;
  v_stats jsonb;
  v_family jsonb;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;

  v_tz := private.member_time_zone(p_space, v_user);
  v_day := (v_now at time zone v_tz)::date;
  if v_now < private.lock_at(p_space, v_user, v_day - 1) then
    v_day := v_day - 1;
  end if;
  v_lock := private.lock_at(p_space, v_user, v_day);
  v_standard := coalesce((select daily_standard_pct from public.space_settings where space_id = p_space), 80);
  v_next := (date_trunc('month', v_day) + interval '1 month')::date;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'title', t.title, 'anchor', t.anchor, 'at_time', to_char(t.at_time, 'HH24:MI'),
           'must', t.must, 'goal_id', t.goal_id, 'pillar', coalesce(g.pillar, 'faith'), 'builtin', t.builtin,
           'done', coalesce(d.done, false))
           order by t.title), '[]'::jsonb)
    into v_tasks
    from private.tasks_on(p_space, v_user, v_day) t
    left join public.goals g on g.id = t.goal_id
    left join public.task_days d on d.task_id = t.id and d.day = v_day;

  select jsonb_build_object('coins', coalesce(m.coins, 0), 'xp', coalesce(m.xp, 0),
                            'streak', coalesce(m.streak, 0), 'best_streak', coalesce(m.best_streak, 0))
    into v_stats
    from (select 1) one
    left join public.member_stats m on m.space_id = p_space and m.user_id = v_user;

  -- The member's current family: everyone in it, with today's progress where they may see it.
  select jsonb_build_object(
           'id', f.id, 'name', f.name,
           'members', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'user_id', fm.user_id, 'first_name', p.first_name, 'me', fm.user_id = v_user,
                      'buddy', exists (select 1 from public.buddy_pairs bp
                                        where bp.family_id = f.id and bp.kind = 'buddy'
                                          and v_user in (bp.member_a, bp.member_b) and fm.user_id in (bp.member_a, bp.member_b)
                                          and fm.user_id <> v_user and bp.started_on <= v_day
                                          and (bp.ended_on is null or v_day < bp.ended_on)),
                      'pct', case when fm.user_id = v_user or private.family_can_see(fm.user_id) then (
                               select case when count(*) = 0 then null
                                           else floor(count(*) filter (where d.done) * 100.0 / count(*))::int end
                                 from private.tasks_on(p_space, fm.user_id, v_day) t
                                 left join public.task_days d on d.task_id = t.id and d.day = v_day)
                             end)
                      order by fm.user_id <> v_user, p.first_name)
               from public.buddy_family_members fm
               join public.profiles p on p.id = fm.user_id
              where fm.family_id = f.id and fm.joined_on <= v_day and (fm.left_on is null or fm.left_on > v_day)), '[]'::jsonb))
    into v_family
    from public.buddy_family_members me
    join public.buddy_families f on f.id = me.family_id
   where me.space_id = p_space and me.user_id = v_user
     and me.joined_on <= v_day and (me.left_on is null or me.left_on > v_day)
   limit 1;

  return jsonb_build_object(
    'day', v_day,
    'now', v_now,
    'lock_at', v_lock,
    'time_zone', v_tz,
    'standard_pct', v_standard,
    'tasks', v_tasks,
    'result', (select jsonb_build_object('status', r.status, 'pct', r.pct) from public.day_results r
                where r.space_id = p_space and r.user_id = v_user and r.day = v_day),
    'yesterday', (select jsonb_build_object('status', r.status, 'pct', r.pct) from public.day_results r
                   where r.space_id = p_space and r.user_id = v_user and r.day = v_day - 1),
    'stats', v_stats,
    -- This week (Monday to the open day): days on track so far.
    'week', (select jsonb_build_object('on_track', count(*) filter (where r.status in ('met', 'perfect')),
                                       'closed', count(*))
               from public.day_results r
              where r.space_id = p_space and r.user_id = v_user
                and r.day >= v_day - (extract(isodow from v_day)::int - 1) and r.day < v_day),
    'family', v_family,
    'has_goals', exists (select 1 from public.goals where space_id = p_space and owner_id = v_user
                          and month = date_trunc('month', v_day)::date and dropped_from is null),
    -- The month-end window is open and next month has no goals yet (C7): plan it.
    'plan_month', case when private.goal_window_open(v_next, v_user)
                         and not exists (select 1 from public.goals where space_id = p_space and owner_id = v_user and month = v_next)
                       then v_next end,
    -- D-06: a day that doesn't count (free, paused or leave), and comeback mode's focus actions.
    'day_off', case
      when exists (select 1 from public.free_days where space_id = p_space and day = v_day) then 'free'
      when exists (select 1 from public.pauses where space_id = p_space and user_id = v_user and cancelled_at is null
                    and v_day between start_day and end_day) then 'paused'
      when exists (select 1 from public.leave_days where space_id = p_space and user_id = v_user and day = v_day and status = 'booked') then 'leave'
    end,
    'focus', (select to_jsonb(c.task_ids) from public.comeback_plans c
               where c.space_id = p_space and c.user_id = v_user and v_day between c.start_day and c.end_day
               order by c.created_at desc limit 1),
    -- D-19: Taraweeh on a Ramadan night. A bonus: on Today and the arc, never in the day's count.
    'bonus', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', t.id, 'title', t.title, 'anchor', t.anchor, 'at_time', null, 'must', false, 'goal_id', null,
                'pillar', 'faith', 'builtin', t.builtin, 'done', coalesce(d.done, false), 'bonus', true)), '[]'::jsonb)
                from private.bonus_on(p_space, v_user, v_day) t
                left join public.task_days d on d.task_id = t.id and d.day = v_day)
  );
end;
$$;


revoke execute on function private.taraweeh_night(date), private.taraweeh_never_must(),
  private.tasks_on(uuid, uuid, date), private.bonus_on(uuid, uuid, date), private.ensure_built_in_salah(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public.set_task_done(uuid, date, boolean, uuid, timestamptz), public.my_day(uuid) from public, anon;
grant execute on function public.set_task_done(uuid, date, boolean, uuid, timestamptz), public.my_day(uuid) to authenticated;
