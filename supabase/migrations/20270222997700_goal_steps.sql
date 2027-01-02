-- GOAL-STEPS (Muheez, 2 January 2027; docs/design/goal-steps): an action can be for a number of days, and can start after another
-- one ends; a goal's target can be worked out from its actions. The database works out every date.
-- * tasks.for_days: on the days it falls on, 1 to 31. Null: all month. Only the version that stands has it: replacing or removing
--   an action clears it, so an action that has done its days can be told from one that was replaced or removed.
-- * tasks.after_series: the action (series_id) of the same goal that it follows.
-- * tasks.step: its place in the list.
-- * goals.target_auto: the target is every planned day times what one tick counts as, kept right when the actions change.
-- The dates stay in effective_from and effective_to, so Today, the 80%, the close, reminders and the family page read them as they
-- do now. Nothing is filled in: a goal saved before this, or by an app that doesn't send the new fields, is exactly as it was.
-- Undo: scripts/oneoff/2027-01-goal-steps-undo.sql.

do $$
declare
  v_before text := current_setting('lock_timeout');
  v_until timestamptz := clock_timestamp() + interval '60 seconds';
begin
  loop
    begin
      perform set_config('lock_timeout', '2s', true);              -- everyone who asks after this waits behind it
      lock table public.tasks in access exclusive mode;
      lock table public.goals in access exclusive mode nowait;
      exit;
    exception when lock_not_available then                         -- lets go of them all
      if clock_timestamp() > v_until then raise exception 'GOAL-STEPS: the tables stayed in use too long; run this update again'; end if;
      perform pg_sleep(0.1);
    end;
  end loop;
  perform set_config('lock_timeout', v_before, true);
end $$;

alter table public.tasks
  add column for_days smallint constraint tasks_for_days_check check (for_days between 1 and 31),
  add column after_series uuid constraint tasks_after_series_check check (after_series <> series_id),
  add column step smallint;
alter table public.goals add column target_auto boolean not null default false;
comment on column public.tasks.for_days is 'GOAL-STEPS: on how many of the days it falls on. Null: all month, or a version that was replaced or removed.';
comment on column public.tasks.after_series is 'GOAL-STEPS: the action of the same goal (series_id) it starts after.';
comment on column public.tasks.step is 'GOAL-STEPS: its place in the goal''s list.';
comment on column public.goals.target_auto is 'GOAL-STEPS: the target is worked out from the actions (private.plan_dates).';
grant select (for_days, after_series, step) on public.tasks to authenticated;

-- Does an action fall on this day?
create function private.falls_on(p_schedule public.task_schedule, p_days smallint[], p_day date)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select case p_schedule
           when 'daily' then true
           when 'weekdays' then extract(isodow from p_day) between 1 and 5
           else extract(dow from p_day)::smallint = any (p_days)
         end
$$;

-- The number of days sent for an action. Null: all month.
create function private.plan_days(p_action jsonb, p_place integer)
returns smallint
language plpgsql
immutable
set search_path = ''
as $$
declare v text := nullif(btrim(p_action ->> 'for_days'), '');
begin
  if v is null then return null; end if;
  if v !~ '^[0-9]{1,2}$' or v::integer not between 1 and 31 then
    raise exception 'plan_bad_days' using errcode = '22023', detail = p_place::text;
  end if;
  return v::smallint;
end;
$$;

-- What each action of a goal follows, taken before a change: {series: series it follows, or null}.
create function private.plan_links(p_goal uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(x.series_id, x.after_series), '{}'::jsonb)
    from (select distinct on (t.series_id) t.series_id, t.after_series from public.tasks t
           where t.goal_id = p_goal order by t.series_id, t.effective_from desc) x
$$;

-- Works out a goal's dates from p_from on, and its target. What has started keeps its first day, and its days gone count; what has
-- finished stays as it is. When the month ends before an action has done its days, it isn't finished, so nothing follows it.
-- p_strict: the actions just saved, in the list's order: one that can't be dated is refused, with its place (and, as a hint, the
-- place of the one the month cuts short). Any other with no day left is kept, dated after the month, where nothing reads it.
create function private.plan_dates(p_goal uuid, p_from date, p_strict uuid[] default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  g public.goals;
  r public.tasks;
  x public.tasks;
  v_end date;
  v_first date;                    -- their first counted day: nothing shows before it
  v_can date;                      -- the first day something new can start
  v_started boolean;
  v_last jsonb := '{}'::jsonb;     -- series: the day it's over
  v_cut jsonb := '{}'::jsonb;      -- series the month cuts short: its place in the list
  v_gone integer;                  -- its days before this version
  v_base date;
  v_got integer;
  v_from date;
  v_to date;
  v_left boolean;
  v_moved boolean;
  v_target bigint;
begin
  select * into g from public.goals where id = p_goal;
  if g.id is null or g.dropped_from is not null
     or not (g.target_auto or exists (select 1 from public.tasks t where t.goal_id = p_goal and (t.for_days is not null or t.after_series is not null))) then
    return;
  end if;
  v_end := (g.month + interval '1 month')::date - 1;
  if p_from > v_end then return; end if;
  v_first := private.first_counted_day(g.space_id, g.owner_id);
  if v_first > v_end then v_first := null; end if;
  v_can := greatest(p_from, g.month, v_first);

  loop
    v_left := false;
    v_moved := false;
    for r in
      select distinct on (t.series_id) t.* from public.tasks t
       where t.goal_id = p_goal and t.builtin is null order by t.series_id, t.effective_from desc
    loop
      -- An ordinary action, or one that was replaced or removed.
      continue when r.for_days is null and (r.after_series is null or r.effective_to is not null);
      continue when v_last ? r.series_id::text;
      v_started := r.effective_from < p_from and r.effective_from >= coalesce(v_first, r.effective_from)
        or exists (select 1 from public.tasks e where e.goal_id = p_goal and e.series_id = r.series_id and e.effective_from < r.effective_from
                      and e.effective_to >= coalesce(v_first, e.effective_to));
      v_base := v_can;
      if r.after_series is not null then
        select * into x from public.tasks t where t.goal_id = p_goal and t.series_id = r.after_series order by t.effective_from desc limit 1;
        if x.id is not null and x.for_days is null then
          if r.id = any (p_strict) then raise exception 'plan_endless' using errcode = '22023', detail = array_position(p_strict, r.id)::text; end if;
        elsif x.id is not null and not v_started then
          if not v_last ? r.after_series::text then v_left := true; continue; end if;
          v_base := greatest(v_can, (v_last ->> r.after_series::text)::date + 1);
        end if;
      end if;
      v_moved := true;

      select count(*) into v_gone from public.tasks e
       cross join lateral generate_series(greatest(e.effective_from, v_first)::timestamp, e.effective_to::timestamp, interval '1 day') d
       where v_started and r.for_days is not null and e.goal_id = p_goal and e.series_id = r.series_id and e.effective_from < r.effective_from
         and private.falls_on(e.schedule, e.days, d::date);
      -- Changed to no more days than it has had: it's done, and the version it had stands.
      if v_started and r.for_days <= v_gone and r.effective_from >= p_from then
        select * into x from public.tasks e where e.goal_id = p_goal and e.series_id = r.series_id and e.effective_from < r.effective_from
         order by e.effective_from desc limit 1;
        delete from public.tasks where id = r.id;
        update public.tasks set for_days = v_gone, after_series = r.after_series, step = r.step where id = x.id;
        v_last := v_last || jsonb_build_object(r.series_id::text, x.effective_to);
        continue;
      end if;
      if v_started then v_base := r.effective_from; end if;
      v_from := r.effective_from;
      select min(y.day), max(y.day), count(*) into v_base, v_to, v_got
        from (select d::date as day from generate_series(v_base::timestamp, v_end::timestamp, interval '1 day') d
               where private.falls_on(r.schedule, r.days, d::date) order by 1 limit greatest(r.for_days - v_gone, case when r.for_days is not null then 1 end)) y;
      if not v_started then
        v_from := v_base;
        if v_from is null then
          if r.id = any (p_strict) then raise exception 'plan_no_days' using errcode = '22023', detail = array_position(p_strict, r.id)::text, hint = coalesce(v_cut ->> r.after_series::text, ''); end if;
          v_from := v_end + 1;
          v_to := v_end + 1;
        end if;
      end if;
      -- Changed to days that don't come again this month: it ends where this version starts.
      v_to := coalesce(v_to, v_from);
      if r.for_days > v_gone + v_got then
        v_cut := v_cut || jsonb_build_object(r.series_id::text, coalesce(array_position(p_strict, r.id), r.step, 0)::text);
      end if;
      v_last := v_last || jsonb_build_object(r.series_id::text, case when v_cut ? r.series_id::text then v_end else v_to end);
      update public.tasks set effective_from = v_from, effective_to = case when r.for_days is not null then v_to end
       where id = r.id and not (v_started and coalesce(effective_to < p_from, false)) and (effective_from <> v_from or effective_to is distinct from case when r.for_days is not null then v_to end);
    end loop;
    exit when not v_left;
    if not v_moved then
      raise exception 'plan_loop' using errcode = '22023', detail = coalesce((
        select min(array_position(p_strict, t.id)) from public.tasks t
         where t.goal_id = p_goal and t.after_series is not null and not v_last ? t.series_id::text and t.id = any (p_strict))::text, '');
    end if;
  end loop;

  if g.target_auto then
    -- As my_goal_progress adds it up: what one tick counts as, for each day it falls on.
    select sum(t.amount::bigint) into v_target
      from public.tasks t
     cross join lateral generate_series(greatest(t.effective_from, g.month, v_first)::timestamp, least(t.effective_to, v_end)::timestamp, interval '1 day') d
     where t.goal_id = p_goal and t.builtin is null and private.falls_on(t.schedule, t.days, d::date);
    v_target := least(100000000, greatest(1, coalesce(v_target, 1)));
    update public.goals set target_value = v_target where id = p_goal and target_value <> v_target;
  end if;
end;
$$;

-- After actions were removed: what followed one follows what it followed (p_links, from before the change).
create function private.plan_mend(p_goal uuid, p_links jsonb, p_from date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.tasks;
  v_end date := (select (g.month + interval '1 month')::date - 1 from public.goals g where g.id = p_goal);
  v_after uuid;
  v_hops integer;
begin
  for r in
    select distinct on (t.series_id) t.* from public.tasks t where t.goal_id = p_goal order by t.series_id, t.effective_from desc
  loop
    continue when r.after_series is null or (r.for_days is null and r.effective_to is not null);
    v_after := r.after_series;
    v_hops := 0;
    while v_after is not null and not exists (
            select 1 from public.tasks t where t.goal_id = p_goal and t.series_id = v_after
               and (t.for_days is not null or t.effective_to is null or t.effective_to >= v_end)) loop
      v_after := case when v_hops < 100 then (p_links ->> v_after::text)::uuid end;
      v_hops := v_hops + 1;
    end loop;
    if v_after = r.series_id then v_after := null; end if;
    if v_after is distinct from r.after_series then
      update public.tasks
         set after_series = v_after,
             effective_from = case when v_after is null and r.for_days is null and r.effective_from > p_from then p_from else r.effective_from end
       where id = r.id;
    end if;
  end loop;
end;
$$;

-- What save_goal and add_goal_actions do once the actions are in: p_ids are theirs, in the order of p_actions. p_before: how many
-- came before them in the list; null keeps the places there are (an app that doesn't know them).
create function private.plan_save(p_goal uuid, p_actions jsonb, p_ids uuid[], p_from date, p_before integer, p_links jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  a jsonb;
  i integer := 0;
  v_ref text;
  v_refs jsonb := '{}'::jsonb;
  v_after uuid;
begin
  for a in select * from jsonb_array_elements(p_actions) loop
    i := i + 1;
    if p_before is not null then
      update public.tasks set step = p_before + i where id = p_ids[i] and step is distinct from p_before + i;
    end if;
    v_ref := nullif(btrim(a ->> 'ref'), '');
    continue when v_ref is null;
    if v_refs ? v_ref then raise exception 'plan_bad_after' using errcode = '22023', detail = i::text; end if;
    v_refs := v_refs || jsonb_build_object(v_ref, (select t.series_id from public.tasks t where t.id = p_ids[i]));
  end loop;
  i := 0;
  for a in select * from jsonb_array_elements(p_actions) loop
    i := i + 1;
    continue when not a ? 'after';
    v_ref := nullif(btrim(a ->> 'after'), '');
    v_after := (v_refs ->> v_ref)::uuid;
    if v_ref is not null and v_after is null then
      select t.series_id into v_after from public.tasks t
       where t.goal_id = p_goal and t.series_id::text = lower(v_ref)
         and (t.for_days is not null or t.effective_to is null or t.effective_to >= (select (g.month + interval '1 month')::date - 1 from public.goals g where g.id = p_goal))
       limit 1;
      if v_after is null then raise exception 'plan_bad_after' using errcode = '22023', detail = i::text; end if;
    end if;
    if v_after = (select t.series_id from public.tasks t where t.id = p_ids[i]) then
      raise exception 'plan_loop' using errcode = '22023', detail = i::text;
    end if;
    -- All month, and following nothing any more: from the first day it can.
    update public.tasks
       set after_series = v_after,
           effective_from = case when v_after is null and for_days is null and effective_from > p_from then p_from else effective_from end
     where id = p_ids[i] and after_series is distinct from v_after;
  end loop;
  perform private.plan_mend(p_goal, p_links, p_from);
  perform private.plan_dates(p_goal, p_from, p_ids);
end;
$$;

-- Every goal of theirs that has a plan, dated again: their first counted day is known only once they accept the rules.
create function private.plan_first_day(p_space uuid, p_user uuid, p_from date)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.plan_dates(g.id, p_from) from public.goals g
   where g.space_id = p_space and g.owner_id = p_user and g.month >= date_trunc('month', p_from)::date and g.dropped_from is null
$$;

-- Nothing in it can go on into the next month: every action was for a number of days.
create function private.plan_is_over(p_goal uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.tasks t where t.goal_id = p_goal and t.for_days is not null)
     and not exists (select 1 from public.tasks t join public.goals g on g.id = t.goal_id
                      where t.goal_id = p_goal and t.for_days is null
                        and (t.effective_to is null or t.effective_to >= (g.month + interval '1 month')::date - 1))
$$;

revoke all on function private.falls_on(public.task_schedule, smallint[], date), private.plan_days(jsonb, integer), private.plan_links(uuid),
  private.plan_dates(uuid, date, uuid[]), private.plan_mend(uuid, jsonb, date), private.plan_save(uuid, jsonb, uuid[], date, integer, jsonb),
  private.plan_first_day(uuid, uuid, date), private.plan_is_over(uuid) from public, anon, authenticated, service_role;

create function pg_temp.gs_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'GOAL-STEPS: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- >> The functions that write or read these rows.
-- A copy starts with no plan of its own; whoever copies says what it keeps.
select pg_temp.gs_patch('private.task_copy(public.tasks, uuid, date, jsonb)',
$o$'effective_to', null, 'created_at', now(),$o$,
$n$'effective_to', null, 'created_at', now(), 'for_days', null, 'after_series', null,$n$);
select pg_temp.gs_patch('public.save_goal(jsonb)',
$o$  v_again boolean := false;
begin$o$,
$n$  v_again boolean := false;
  v_steps boolean := coalesce((p ->> 'steps')::boolean, false);   -- GOAL-STEPS: the list is whole
  v_auto boolean;
  v_links jsonb;
begin$n$);
select pg_temp.gs_patch('public.save_goal(jsonb)',
$o$  v_start := private.goal_change_starts(v_month, case when not v_again then v_goal end);
$o$,
$n$  v_start := private.goal_change_starts(v_month, case when not v_again then v_goal end);
  -- GOAL-STEPS: an app that doesn't know the worked-out target leaves it on, unless it sends another.
  v_auto := case when p ? 'target_auto' then coalesce((p ->> 'target_auto')::boolean, false)
                 else coalesce((select g.target_auto and g.target_value = (p ->> 'target_value')::integer and g.target_unit = btrim(p ->> 'target_unit')
                                  from public.goals g where g.id = v_goal), false) end;
  if v_auto and nullif(btrim(p ->> 'target_unit'), '') is null then p := p || '{"target_unit": "actions"}'::jsonb; end if;
  v_links := private.plan_links(v_goal);
$n$);
select pg_temp.gs_patch('public.save_goal(jsonb)',
$o$title, why, target_value, target_unit, position)$o$,
$n$title, why, target_value, target_auto, target_unit, position)$n$);
select pg_temp.gs_patch('public.save_goal(jsonb)',
$o$            (p ->> 'target_value')::integer, btrim(p ->> 'target_unit'),$o$,
$n$            case when v_auto then 1 else (p ->> 'target_value')::integer end, v_auto, btrim(p ->> 'target_unit'),$n$);
select pg_temp.gs_patch('public.save_goal(jsonb)',
$o$           target_value = (p ->> 'target_value')::integer,$o$,
$n$           target_value = case when v_auto then target_value else (p ->> 'target_value')::integer end,
           target_auto = v_auto,$n$);
select pg_temp.gs_patch('public.save_goal(jsonb)',
$o$or v_old.amount = (v_action ->> 'amount')::integer);$o$,
$n$or v_old.amount = (v_action ->> 'amount')::integer)
        and (not v_action ? 'for_days' or v_old.for_days is not distinct from private.plan_days(v_action, cardinality(v_keep) + 1));$n$);
select pg_temp.gs_patch('public.save_goal(jsonb)',
$o$        update public.tasks set effective_to = v_start - 1 where id = v_old.id;$o$,
$n$        update public.tasks set effective_to = v_start - 1, for_days = null where id = v_old.id;$n$);
select pg_temp.gs_patch('public.save_goal(jsonb)',
$o$    if not v_had_old then
      -- A new action$o$,
$n$    v_fields := v_fields || jsonb_build_object(   -- GOAL-STEPS: what isn't sent stays
      'for_days', case when v_action ? 'for_days' then private.plan_days(v_action, cardinality(v_keep) + 1) when v_had_old then v_old.for_days end,
      'after_series', case when v_had_old then v_old.after_series end, 'step', case when v_had_old then v_old.step end);
    if not v_had_old then
      -- A new action$n$);
select pg_temp.gs_patch('public.save_goal(jsonb)',
$o$target = c.target, excused = c.excused,$o$,
$n$target = c.target, excused = c.excused,
             for_days = c.for_days, after_series = c.after_series, step = c.step,$n$);
select pg_temp.gs_patch('public.save_goal(jsonb)',
$o$     and (coalesce(x.effective_to, 'infinity') >= (v_month$o$,
$n$     and ((v_steps and x.for_days is not null)   -- GOAL-STEPS: this app shows an action that ends early
          or coalesce(x.effective_to, 'infinity') >= (v_month$n$);
select pg_temp.gs_patch('public.save_goal(jsonb)',
$o$  update public.tasks set effective_to = v_start - 1
   where goal_id = v_goal and owner_id = v_user and not (id = any (v_keep))
     and effective_from < v_start and (effective_to is null or effective_to >= v_start);

  return v_goal;
end;$o$,
$n$  update public.tasks set effective_to = v_start - 1, for_days = null
   where goal_id = v_goal and owner_id = v_user and not (id = any (v_keep))
     and effective_from < v_start and (effective_to is null or effective_to >= v_start)
     and (v_steps or for_days is null or effective_to >= (v_month + interval '1 month')::date - 1);

  perform private.plan_save(v_goal, p -> 'actions', v_keep, v_start, case when v_steps then 0 end, v_links);   -- GOAL-STEPS
  return v_goal;
end;$n$);
select pg_temp.gs_patch('public.add_goal_actions(uuid, jsonb)',
$o$must, amount, target, excused, effective_from)$o$,
$n$must, amount, target, excused, for_days, effective_from)$n$);
select pg_temp.gs_patch('public.add_goal_actions(uuid, jsonb)',
$o$            coalesce((a ->> 'excused')::boolean, false),
            v_start)$o$,
$n$            coalesce((a ->> 'excused')::boolean, false),
            private.plan_days(a, cardinality(v_ids) + 1),   -- GOAL-STEPS
            v_start)$n$);
select pg_temp.gs_patch('public.add_goal_actions(uuid, jsonb)',
$o$  return v_ids;
end;$o$,
$n$  perform private.plan_save(g.id, p_actions, v_ids, v_start,   -- GOAL-STEPS: after the ones there are
    (select max(t.step)::integer from public.tasks t where t.goal_id = g.id), private.plan_links(g.id));
  return v_ids;
end;$n$);
-- An approved change moves what hasn't started.
select pg_temp.gs_patch('private.apply_action_change(uuid, date)',
$o$  v_n integer;
begin$o$,
$n$  v_n integer;
  v_links jsonb;   -- GOAL-STEPS
  v_goal uuid;
begin$n$);
select pg_temp.gs_patch('private.apply_action_change(uuid, date)',
$o$  if r.kind = 'delete' then
$o$,
$n$  select jsonb_object_agg(x, private.plan_links(x)) into v_links from unnest(v_goals) x;   -- GOAL-STEPS
  if r.kind = 'delete' then
$n$);
select pg_temp.gs_patch('private.apply_action_change(uuid, date)',
$o$    update public.tasks set effective_to = p_from - 1
     where$o$,
$n$    update public.tasks set effective_to = p_from - 1, for_days = null
     where$n$);
select pg_temp.gs_patch('private.apply_action_change(uuid, date)',
$o$      update public.tasks set effective_to = p_from - 1 where id = v_cur.id;$o$,
$n$      update public.tasks set effective_to = p_from - 1, for_days = null where id = v_cur.id;$n$);
select pg_temp.gs_patch('private.apply_action_change(uuid, date)',
$o$                                target, excused, effective_from, effective_to)$o$,
$n$                                target, excused, for_days, after_series, step, effective_from, effective_to)$n$);
select pg_temp.gs_patch('private.apply_action_change(uuid, date)',
$o$v_cur.excused, p_from, v_cur.effective_to);$o$,
$n$v_cur.excused,
              v_cur.for_days, v_cur.after_series, v_cur.step, p_from, v_cur.effective_to);$n$);
select pg_temp.gs_patch('private.apply_action_change(uuid, date)',
$o$  if v_touched = 0 then raise exception 'action_gone' using errcode = 'P0001'; end if;
end;$o$,
$n$  if v_touched = 0 then raise exception 'action_gone' using errcode = 'P0001'; end if;
  foreach v_goal in array v_goals loop   -- GOAL-STEPS
    perform private.plan_mend(v_goal, v_links -> v_goal::text, p_from);
    perform private.plan_dates(v_goal, p_from);
  end loop;
end;$n$);
-- The month's end: an action for a number of days isn't carried, and a goal with nothing else isn't either.
select pg_temp.gs_patch('private.carry_goals(uuid, uuid, date, date, date)',
$o$                where g.space_id = p_space and g.owner_id = p_user and g.month = p_from and g.dropped_from is null
$o$,
$n$                where g.space_id = p_space and g.owner_id = p_user and g.month = p_from and g.dropped_from is null
                  and not private.plan_is_over(g.id)   -- GOAL-STEPS
$n$);
select pg_temp.gs_patch('private.carry_goals(uuid, uuid, date, date, date)',
$o$target_value, target_unit, position, kept_from)$o$,
$n$target_value, target_unit, target_auto, position, kept_from)$n$);
select pg_temp.gs_patch('private.carry_goals(uuid, uuid, date, date, date)',
$o$v_old.target_value, v_old.target_unit, v_old.position, v_old.id)$o$,
$n$v_old.target_value, v_old.target_unit, v_old.target_auto, v_old.position, v_old.id)$n$);
select pg_temp.gs_patch('private.carry_goals(uuid, uuid, date, date, date)',
$o$     where t.goal_id = v_old.id and (t.effective_to is null$o$,
$n$     where t.goal_id = v_old.id and t.for_days is null and (t.effective_to is null$n$);
select pg_temp.gs_patch('private.carry_goals(uuid, uuid, date, date, date)',
$o$    v_count := v_count + 1;$o$,
$n$    perform private.plan_dates(v_new, p_start);   -- GOAL-STEPS: a worked-out target, for the new month
    v_count := v_count + 1;$n$);
select pg_temp.gs_patch('public.confirm_month_plan(uuid, date, jsonb)',
$o$    continue when not found;
$o$,
$n$    continue when not found or private.plan_is_over(v_old.id);   -- GOAL-STEPS
$n$);
select pg_temp.gs_patch('public.confirm_month_plan(uuid, date, jsonb)',
$o$target_value, target_unit, position, kept_from)$o$,
$n$target_value, target_unit, target_auto, position, kept_from)$n$);
select pg_temp.gs_patch('public.confirm_month_plan(uuid, date, jsonb)',
$o$v_old.target_value, v_old.target_unit, v_old.position, v_old.id)$o$,
$n$v_old.target_value, v_old.target_unit, v_old.target_auto, v_old.position, v_old.id)$n$);
select pg_temp.gs_patch('public.confirm_month_plan(uuid, date, jsonb)',
$o$       where t.goal_id = v_old.id and (t.effective_to is null$o$,
$n$       where t.goal_id = v_old.id and t.for_days is null and (t.effective_to is null$n$);
select pg_temp.gs_patch('public.confirm_month_plan(uuid, date, jsonb)',
$o$                           and r.kind = 'delete' and r.status = 'approved' and r.effective_from = t.effective_to + 1);
$o$,
$n$                           and r.kind = 'delete' and r.status = 'approved' and r.effective_from = t.effective_to + 1);
      perform private.plan_dates(v_new, p_month);   -- GOAL-STEPS
$n$);
-- Her own marks, on an action that ends early too.
select pg_temp.gs_patch('public.my_excused_actions()',
$o$     and (t.effective_to is null
$o$,
$n$     and (t.effective_to is null or t.for_days is not null
$n$);
-- "Starts on": never a day after the goal's month.
select pg_temp.gs_patch('private.nothing_to_tick(uuid, uuid, date)',
$o$g.month >= date_trunc('month', p_day)::date and g.dropped_from is null));$o$,
$n$g.month >= date_trunc('month', p_day)::date and g.dropped_from is null
                                      and t.effective_from < (g.month + interval '1 month')::date));   -- GOAL-STEPS$n$);
-- The first counted day, once the rules are accepted.
select pg_temp.gs_patch('private.rules_accepted()',
$o$and first_day is null;
  return null;$o$,
$n$and first_day is null;
  if found then perform private.plan_first_day(new.space_id, new.user_id, private.member_date(new.space_id, new.user_id) + 1); end if;   -- GOAL-STEPS
  return null;$n$);
-- "Up next" on Today.
select pg_temp.gs_patch('public.my_day(uuid)',
$o$                left join public.task_days d on d.task_id = t.id and d.day = v_day)
  );
end;$o$,
$n$                left join public.task_days d on d.task_id = t.id and d.day = v_day)
  ) || coalesce((select jsonb_build_object('up_next', jsonb_build_object('id', t.id, 'title', t.title, 'day', t.effective_from))   -- GOAL-STEPS
                   from public.tasks t join public.goals g on g.id = t.goal_id
                  where t.space_id = p_space and t.owner_id = v_user and t.after_series is not null and t.effective_from > v_day
                    and g.month = date_trunc('month', v_day)::date and g.dropped_from is null and t.effective_from < v_next
                    and (t.for_days is not null or t.effective_to is null)
                    and not exists (select 1 from public.tasks e where e.goal_id = t.goal_id and e.series_id = t.series_id and e.effective_from < t.effective_from)
                  order by t.effective_from, t.step, t.title limit 1), '{}'::jsonb);
end;$n$);

drop function pg_temp.gs_patch(regprocedure, text, text);
