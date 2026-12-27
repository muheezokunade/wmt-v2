-- COACH-RAMADAN: a goal whose actions run from 1 Ramadan to the last day of Ramadan, and not a day more. Off by default.
-- 1 Ramadan is read from private.ramadan_periods when the plan is saved, and never typed. If the moon changes the dates,
-- a plan that hasn't started moves with them, and so does the end. The actions are ordinary ones in every other way.
-- For every other goal, everything here does exactly what it did before.

-- People are ticking while this runs: both tables together, before anything else (docs/engineering/busy-tables.md).
do $$
declare
  v_before text := current_setting('lock_timeout');
  v_until timestamptz := clock_timestamp() + interval '60 seconds';
begin
  loop
    begin
      perform set_config('lock_timeout', '2s', true);     -- nothing is held yet; but everyone who asks after this waits behind it
      lock table public.tasks in access exclusive mode;
      lock table public.goals in access exclusive mode nowait;  -- at once, or let go: someone may hold it and be waiting for us
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_until then raise exception 'COACH-RAMADAN: the tables stayed in use too long; run this update again'; end if;
      perform pg_sleep(0.1);
    end;
  end loop;
  perform set_config('lock_timeout', v_before, true);
end $$;

select private.allow_feature_flag('coach_ramadan', 'COACH-RAMADAN: off until Muheez has approved the plan for Ramadan');

alter table public.goals
  add column ramadan_year smallint,
  add column starts_on date,
  add column ends_on date,
  add constraint goals_ramadan_dates check (
    (ramadan_year is null and starts_on is null and ends_on is null)
    or (ramadan_year is not null and starts_on is not null and ends_on is not null and starts_on <= ends_on));
comment on column public.goals.ends_on is 'A Ramadan plan ends by itself after this day. Not effective_to on its actions: the app reads that as "removed" (COACH-RAMADAN).';
grant select (ramadan_year, starts_on, ends_on) on public.goals to authenticated;

-- What works out a day, patched where it stands: each has the one line that knows when a goal was dropped.
do $$
declare
  f regprocedure;
  def text;
  old text := '(g.dropped_from is null or p_day < g.dropped_from)';
begin
  foreach f in array array['private.tasks_on(uuid,uuid,date)', 'private.set_aside_on(uuid,uuid,date)', 'private.prayers_paused(uuid,uuid,date)']::regprocedure[] loop
    def := pg_get_functiondef(f);
    if (length(def) - length(replace(def, old, ''))) / length(old) <> 1 then raise exception 'COACH-RAMADAN: % has changed; update this migration', f; end if;
    execute replace(def, old, old || ' and (g.ends_on is null or p_day <= g.ends_on)');
  end loop;
  -- A plan that has ended isn't one of "all their actions": a pause of the rest pauses the prayers too, as it should.
  f := 'private.pause_covers_all(uuid,uuid,uuid[],date,date)'; def := pg_get_functiondef(f); old := '(g.dropped_from is null or g.dropped_from > p_start)';
  if (length(def) - length(replace(def, old, ''))) / length(old) <> 2 then raise exception 'COACH-RAMADAN: % has changed; update this migration', f; end if;
  execute replace(def, old, old || ' and (g.ends_on is null or g.ends_on >= p_start)');

  -- Next month: a plan goes on only if Ramadan does. (No row for that year changes nothing here: the dates are on the goal.)
  f := 'private.carry_goals(uuid,uuid,date,date,date)'; def := pg_get_functiondef(f); old := 'g.month = p_from and g.dropped_from is null';
  if (length(def) - length(replace(def, old, ''))) / length(old) <> 1 then raise exception 'COACH-RAMADAN: % has changed; update this migration', f; end if;
  execute replace(def, old, old || ' and (g.ends_on is null or g.ends_on >= p_start)');
  f := 'public.confirm_month_plan(uuid,date,jsonb)'; def := pg_get_functiondef(f); old := E'    continue when not found;\n';
  if (length(def) - length(replace(def, old, ''))) / length(old) <> 1 then raise exception 'COACH-RAMADAN: % has changed; update this migration', f; end if;
  execute replace(def, old, old || E'    continue when v_old.ends_on < p_month;   -- COACH-RAMADAN: it ended with Ramadan\n');

  -- A plan that has ended takes no more changes, and one approved on its last day says so instead of failing.
  f := 'public.request_action_change(uuid,text,jsonb,text,uuid)'; def := pg_get_functiondef(f); old := '(g.dropped_from is not null and g.dropped_from <= v_today + 1)';
  if (length(def) - length(replace(def, old, ''))) / length(old) <> 1 then raise exception 'COACH-RAMADAN: % has changed; update this migration', f; end if;
  execute replace(def, old, old || ' or g.ends_on <= v_today');
  f := 'private.apply_action_change(uuid,date)'; def := pg_get_functiondef(f); old := 'if v_cur.id is null then raise exception ''action_gone''';
  if (length(def) - length(replace(def, old, ''))) / length(old) <> 1 then raise exception 'COACH-RAMADAN: % has changed; update this migration', f; end if;
  execute replace(def, old, 'if v_cur.id is null or exists (select 1 from public.goals g where g.id = v_cur.goal_id and g.ends_on < p_from) then raise exception ''action_gone''');
end $$;

-- How many ticks a goal's actions, as they are now, can earn from one day to another: the app's own target (src/lib/coachPlan.ts, targetOf).
create function private.plan_ticks(p_goal uuid, p_from date, p_to date)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(t.amount), 0)::integer
    from public.tasks t
   cross join lateral generate_series(p_from, p_to, interval '1 day') d
   where t.goal_id = p_goal and t.effective_to is null
     and case t.schedule when 'daily' then true when 'weekdays' then extract(isodow from d) between 1 and 5
              else extract(dow from d)::smallint = any (t.days) end
$$;

-- The last day of a plan in its own month.
create function private.plan_last(g public.goals)
returns date
language sql
immutable
set search_path = ''
as $$ select least((g.month + interval '1 month')::date - 1, g.ends_on) $$;

-- The copy for next month is the same plan, with a target for the days that are left.
create function private.goal_ramadan_copy()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.goals;
  v_was integer;
  v_now integer;
begin
  select * into g from public.goals where id = new.kept_from and ramadan_year is not null;
  if not found then return new; end if;
  new.ramadan_year := g.ramadan_year; new.starts_on := g.starts_on; new.ends_on := g.ends_on;
  v_was := private.plan_ticks(g.id, g.starts_on, private.plan_last(g));
  v_now := private.plan_ticks(g.id, greatest(new.month, g.starts_on), private.plan_last(new));
  if v_was > 0 and v_now > 0 then
    new.target_value := greatest(1, ceil(g.target_value::numeric * v_now / v_was))::integer;
  end if;
  return new;
end;
$$;
create trigger goals_ramadan_copy before insert on public.goals for each row when (new.kept_from is not null) execute function private.goal_ramadan_copy();

-- Whatever saves an action (the editor, a copy, an approved request), a plan's never starts before Ramadan, or after it.
create function private.task_in_ramadan()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_starts date;
  v_ends date;
begin
  select starts_on, ends_on into v_starts, v_ends from public.goals where id = new.goal_id and ramadan_year is not null;
  if not found then return new; end if;
  if tg_op = 'UPDATE' and new.effective_from = old.effective_from then return new; end if;
  new.effective_from := greatest(new.effective_from, v_starts);
  if new.effective_from > v_ends then raise exception 'no_days_left'; end if;
  return new;
end;
$$;
create trigger tasks_in_ramadan before insert or update of effective_from on public.tasks
  for each row when (new.goal_id is not null) execute function private.task_in_ramadan();

-- The Ramadan that can be planned: from the 1st of the month it starts in, while at least one whole day of it is left.
create function private.ramadan_to_plan(p_today date)
returns private.ramadan_periods
language sql
stable
security definer
set search_path = ''
as $$
  select r from private.ramadan_periods r
   where p_today >= date_trunc('month', r.starts_on)::date and p_today < r.ends_on
   order by r.starts_on limit 1
$$;

-- The chat ----------------------------------------------------------------------------------------------------------------
alter table public.coach_sessions add column ramadan boolean not null default false;

/* For my_coach(): the days a plan would have, or null when there's no Ramadan to plan, it's off, or the coach is. */
create function private.coach_ramadan(p_user uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('starts', greatest(r.starts_on, d.today + 1), 'ends', r.ends_on, 'begun', d.today >= r.starts_on)
    from (select private.member_today(p_user) as today) d
   cross join lateral private.ramadan_to_plan(d.today) r
   where r.hijri_year is not null and private.coach_open_for(p_user) and not private.coach_shut(p_user)
     and exists (select 1 from public.memberships m
                  where m.user_id = p_user and m.status = 'active' and public.feature_enabled('coach', m.space_id) and public.feature_enabled('coach_ramadan', m.space_id))
$$;

-- coach_turn_begin() also takes whether a new chat is this one. Not given: exactly as before, so the Worker that's live goes on.
-- The Worker is told only that it is, never the dates.
do $$
declare
  def text := pg_get_functiondef('public.coach_turn_begin(uuid, uuid, uuid, uuid, date, text[], uuid[], text, text, bigint, uuid, boolean)'::regprocedure);
  part text[];
begin
  foreach part slice 1 in array array[
    ['p_back boolean DEFAULT false)', 'p_back boolean DEFAULT false, p_ramadan boolean DEFAULT false)'],
    ['    if v_session.back and not public.feature_enabled(''coach_back'', p_space) then',
     '    if v_session.ramadan and (not public.feature_enabled(''coach_ramadan'', p_space) or private.coach_ramadan(p_user) is null) then return jsonb_build_object(''error'', ''ended''); end if;' || chr(10) ||
     '    if v_session.back and not public.feature_enabled(''coach_back'', p_space) then'],
    ['    if coalesce(p_back, false) then' || chr(10),
     '    if coalesce(p_ramadan, false) then' || chr(10) ||
     '      if p_for_goal is not null or coalesce(p_back, false) then raise exception ''bad_request'' using errcode = ''22023''; end if;' || chr(10) ||
     '      if not public.feature_enabled(''coach_ramadan'', p_space) or private.coach_ramadan(p_user) is null then return jsonb_build_object(''error'', ''closed''); end if;' || chr(10) ||
     '      p_areas := ''{}'';' || chr(10) ||
     '    end if;' || chr(10) ||
     '    if coalesce(p_back, false) then' || chr(10)],
    ['(space_id, user_id, month, for_goal, back, areas, goal_ids)', '(space_id, user_id, month, for_goal, back, ramadan, areas, goal_ids)'],
    ['p_for_goal, coalesce(p_back, false), ', 'p_for_goal, coalesce(p_back, false), coalesce(p_ramadan, false), '],
    ['    || case when v_session.back then', '    || case when v_session.ramadan then ''{"ramadan":true}''::jsonb else ''{}''::jsonb end' || chr(10) || '    || case when v_session.back then']
  ] loop
    if (length(def) - length(replace(def, part[1], ''))) / length(part[1]) <> 1 then
      raise exception 'COACH-RAMADAN: coach_turn_begin has changed (%); update this migration', part[1];
    end if;
    def := replace(def, part[1], part[2]);
  end loop;
  -- One function, never two of the same name.
  drop function public.coach_turn_begin(uuid, uuid, uuid, uuid, date, text[], uuid[], text, text, bigint, uuid, boolean);
  execute def;

  def := pg_get_functiondef('public.my_coach()'::regprocedure);
  foreach part slice 1 in array array[
    ['''back'', c.back,', '''back'', c.back, ''ramadan'', c.ramadan,'],
    ['case when private.coach_back_open(v_user) then', 'coalesce((select jsonb_build_object(''ramadan'', r) from private.coach_ramadan(v_user) r where r is not null), ''{}''::jsonb) || case when private.coach_back_open(v_user) then']
  ] loop
    if (length(def) - length(replace(def, part[1], ''))) / length(part[1]) <> 1 then
      raise exception 'COACH-RAMADAN: my_coach has changed (%); update this migration', part[1];
    end if;
    def := replace(def, part[1], part[2]);
  end loop;
  execute def;
end $$;

-- Saved by the goal editor's own save, then given Ramadan's days. All of it, or none.
create function public.save_ramadan_plan(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_space uuid := (p ->> 'space_id')::uuid;
  v_today date;
  r private.ramadan_periods;
  v_first date;
  v_goal uuid;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(v_space) then raise exception 'not_a_member' using errcode = '42501'; end if;
  if not public.feature_enabled('coach_ramadan', v_space) then raise exception 'closed' using errcode = '22023'; end if;
  if nullif(p ->> 'id', '') is not null then raise exception 'only_new_goals' using errcode = '22023'; end if;
  -- The dates can't move between reading them and saving.
  perform 1 from private.ramadan_periods for share;
  v_today := private.member_today(v_user);
  r := private.ramadan_to_plan(v_today);
  if r.hijri_year is null then raise exception 'no_ramadan' using errcode = '22023'; end if;
  v_first := greatest(r.starts_on, v_today + 1);
  v_goal := public.save_goal(p || jsonb_build_object('month', date_trunc('month', v_first)::date));
  update public.goals set ramadan_year = r.hijri_year, starts_on = v_first, ends_on = r.ends_on where id = v_goal and ramadan_year is null;
  update public.tasks t set effective_from = v_first from public.goals g
   where g.id = v_goal and g.starts_on = v_first and t.goal_id = g.id and t.effective_from < v_first;
  return v_goal;
end;
$$;

-- The moon: an admin corrects the row, and every plan of that Ramadan moves with it.
--   The start moves only if the plan hasn't started: its first day is still to come, or is today with none of it ticked.
--   Nothing is ever added to a day that has already begun, so nobody misses an action that appeared at noon.
--   A target that was the app's own count is counted again; one they typed stays.
create function private.ramadan_moved()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.goals;
  v_today date;
  v_ticked boolean;
  v_own boolean;
  v_starts date;
  v_ends date;
begin
  for g in select * from public.goals where ramadan_year = new.hijri_year and dropped_from is null order by id for update loop
    v_today := private.member_today(g.owner_id);
    v_ticked := exists (select 1 from public.task_days d join public.tasks t on t.id = d.task_id where t.goal_id = g.id and d.day = v_today and d.done);
    v_starts := g.starts_on; v_ends := g.ends_on;
    -- Only the plans that began with Ramadan: one saved halfway through starts the day after it was saved.
    if g.starts_on = old.starts_on and new.starts_on <> old.starts_on then
      if new.starts_on > g.starts_on and (g.starts_on > v_today or (g.starts_on = v_today and not v_ticked)) then v_starts := new.starts_on;
      elsif new.starts_on < g.starts_on and g.starts_on > v_today then v_starts := greatest(new.starts_on, v_today + 1);
      end if;
    end if;
    if new.ends_on <> g.ends_on and g.ends_on >= v_today then
      v_ends := greatest(new.ends_on, v_starts, case when v_ticked then v_today else v_today - 1 end);
    end if;
    continue when v_starts = g.starts_on and v_ends = g.ends_on;

    v_own := g.target_value = private.plan_ticks(g.id, greatest(g.starts_on, g.month), private.plan_last(g));
    update public.goals set starts_on = v_starts, ends_on = v_ends where id = g.id;
    update public.tasks set effective_from = v_starts
     where goal_id = g.id and v_starts <> g.starts_on
       and (effective_from = g.starts_on or effective_from < v_starts) and (effective_to is null or effective_to >= v_starts);
    if v_own then
      select * into g from public.goals where id = g.id;
      update public.goals set target_value = greatest(1, private.plan_ticks(g.id, greatest(g.starts_on, g.month), private.plan_last(g))) where id = g.id;
    end if;
  end loop;
  return null;
end;
$$;
create trigger ramadan_moved after update of starts_on, ends_on on private.ramadan_periods
  for each row when (old.starts_on is distinct from new.starts_on or old.ends_on is distinct from new.ends_on) execute function private.ramadan_moved();

revoke execute on function private.plan_ticks(uuid, date, date), private.plan_last(public.goals), private.goal_ramadan_copy(), private.task_in_ramadan(),
  private.ramadan_to_plan(date), private.ramadan_moved(), private.coach_ramadan(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.save_ramadan_plan(jsonb) from public, anon, service_role;
grant execute on function public.save_ramadan_plan(jsonb) to authenticated;
revoke execute on function public.coach_turn_begin(uuid, uuid, uuid, uuid, date, text[], uuid[], text, text, bigint, uuid, boolean, boolean) from public, anon, authenticated;
grant execute on function public.coach_turn_begin(uuid, uuid, uuid, uuid, date, text[], uuid[], text, text, bigint, uuid, boolean, boolean) to service_role;
