-- GOAL-REF (Reviewer, #27, 19 Dec 16:50): each old-app action had a goal (goal_ref) and a daily target
-- (daily_target), and the move kept neither. This adds:
-- 1. migration.old_goals.goal_ref and .daily_target, for export-old.sql and load-export.sql to carry.
-- 2. tasks.target: an action's daily target ("15-20 mins"), shown on Today under the action and edited in the action
--    editor. It only describes the action: no score, tick, MUST or goal rule reads it.
-- 3. save_goal and confirm_month_plan carry it: a new version of an action, and next month's copy, keep its target;
--    changing only the target edits the action in place.
-- scripts/migration/goal-ref.sql fills the targets and regroups moved actions by goal after a move. migration.run is
-- unchanged.

alter table migration.old_goals add column goal_ref text, add column daily_target text;

alter table public.tasks add column target text check (target is null or char_length(target) between 1 and 60);
comment on column public.tasks.target is 'GOAL-REF: the action''s daily target, e.g. "15-20 mins". Shown only; nothing scores it.';

-- A target as the member typed it: trimmed, spaces collapsed, empty as none, at most 60 characters.
create function private.action_target(p text)
returns text
language sql
immutable
set search_path = ''
as $$ select nullif(left(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')), 60), '') $$;
revoke execute on function private.action_target(text) from public, anon, authenticated;

create or replace function public.save_goal(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_space uuid := (p ->> 'space_id')::uuid;
  v_month date := (p ->> 'month')::date;
  v_goal uuid := nullif(p ->> 'id', '')::uuid;
  v_today date;
  v_start date;
  v_action jsonb;
  v_keep uuid[] := '{}';
  v_old public.tasks%rowtype;
  v_had_old boolean;
  v_same boolean;
  v_new_id uuid;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(v_space) then raise exception 'not_a_member' using errcode = '42501'; end if;
  if v_month is null or extract(day from v_month) <> 1 then raise exception 'bad_month'; end if;
  v_today := private.member_today(v_user);
  if v_month < date_trunc('month', v_today)::date then raise exception 'month_closed'; end if;
  if jsonb_array_length(coalesce(p -> 'actions', '[]'::jsonb)) = 0 then raise exception 'needs_an_action'; end if;
  if v_goal is not null and not exists (
       select 1 from public.goals where id = v_goal and owner_id = v_user and space_id = v_space and dropped_from is null) then
    raise exception 'goal_not_found';
  end if;

  v_start := private.goal_change_starts(v_month, v_goal);

  if v_goal is null then
    insert into public.goals (space_id, owner_id, month, pillar, title, why, target_value, target_unit, position)
    values (v_space, v_user, v_month, (p ->> 'pillar')::public.pillar, btrim(p ->> 'title'), nullif(btrim(p ->> 'why'), ''),
            (p ->> 'target_value')::integer, btrim(p ->> 'target_unit'),
            coalesce((select max(position) + 1 from public.goals where owner_id = v_user and month = v_month and space_id = v_space), 0))
    returning id into v_goal;
  else
    update public.goals
       set pillar = (p ->> 'pillar')::public.pillar,
           title = btrim(p ->> 'title'),
           why = nullif(btrim(p ->> 'why'), ''),
           target_value = (p ->> 'target_value')::integer,
           target_unit = btrim(p ->> 'target_unit')
     where id = v_goal;
  end if;

  for v_action in select * from jsonb_array_elements(p -> 'actions') loop
    v_had_old := false;
    if nullif(v_action ->> 'id', '') is not null then
      select * into v_old from public.tasks
       where id = (v_action ->> 'id')::uuid and goal_id = v_goal and owner_id = v_user
         and (effective_to is null or effective_to >= v_start);
      v_had_old := found;
    end if;
    if v_had_old then
      v_same := v_old.title = btrim(v_action ->> 'title')
        and v_old.schedule = coalesce((v_action ->> 'schedule')::public.task_schedule, 'daily')
        and v_old.days is not distinct from (select array_agg(d::smallint order by d::smallint) from jsonb_array_elements_text(case when jsonb_typeof(v_action -> 'days') = 'array' then v_action -> 'days' else '[]'::jsonb end) d)
        and v_old.anchor = coalesce((v_action ->> 'anchor')::public.time_anchor, 'any_time')
        and v_old.at_time is not distinct from nullif(v_action ->> 'at_time', '')::time
        and v_old.must = coalesce((v_action ->> 'must')::boolean, false)
        and (nullif(v_action ->> 'amount', '') is null or v_old.amount = (v_action ->> 'amount')::smallint);
      if v_same then
        -- GOAL-REF: the daily target only describes the action (no score reads it), so changing it alone edits this
        -- version and any later one in place, from today, without a new version. No 'target' key: keep it.
        if v_action ? 'target' and v_old.target is distinct from private.action_target(v_action ->> 'target') then
          update public.tasks set target = private.action_target(v_action ->> 'target')
           where series_id = v_old.series_id and owner_id = v_user and goal_id = v_goal
             and (effective_to is null or effective_to >= v_old.effective_from);
        end if;
        v_keep := v_keep || v_old.id;
        continue;
      end if;
      if v_old.effective_from >= v_start then
        delete from public.tasks where id = v_old.id;              -- not started yet: replace in place
      else
        update public.tasks set effective_to = v_start - 1 where id = v_old.id;
      end if;
    end if;
    insert into public.tasks (space_id, owner_id, goal_id, series_id, title, schedule, days, anchor, at_time, must, amount, target, effective_from)
    values (
      v_space, v_user, v_goal,
      case when v_had_old then v_old.series_id else gen_random_uuid() end,
      btrim(v_action ->> 'title'),
      coalesce((v_action ->> 'schedule')::public.task_schedule, 'daily'),
      (select array_agg(d::smallint order by d::smallint) from jsonb_array_elements_text(case when jsonb_typeof(v_action -> 'days') = 'array' then v_action -> 'days' else '[]'::jsonb end) d),
      coalesce((v_action ->> 'anchor')::public.time_anchor, 'any_time'),
      nullif(v_action ->> 'at_time', '')::time,
      coalesce((v_action ->> 'must')::boolean, false),
      -- No amount given: keep the action's own (also when it's replaced before it starts), else 1.
      coalesce(nullif(v_action ->> 'amount', '')::smallint, case when v_had_old then v_old.amount end),
      -- GOAL-REF: the daily target given, else the one the action had (a new version carries it over).
      case when v_action ? 'target' then private.action_target(v_action ->> 'target') when v_had_old then v_old.target end,
      v_start
    )
    returning id into v_new_id;
    v_keep := v_keep || v_new_id;
  end loop;

  -- Actions left out of the list: end before the change starts (or vanish if not started).
  delete from public.tasks
   where goal_id = v_goal and owner_id = v_user and not (id = any (v_keep)) and effective_from >= v_start;
  update public.tasks set effective_to = v_start - 1
   where goal_id = v_goal and owner_id = v_user and not (id = any (v_keep))
     and effective_from < v_start and (effective_to is null or effective_to >= v_start);

  return v_goal;
end;
$$;

create or replace function public.confirm_month_plan(p_space uuid, p_month date, p_decisions jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_item jsonb;
  v_old public.goals%rowtype;
  v_new uuid;
  v_map jsonb := '{}'::jsonb;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_a_member' using errcode = '42501'; end if;
  if p_month is null or extract(day from p_month) <> 1 then raise exception 'bad_month'; end if;
  if not private.goal_window_open(p_month, v_user) then raise exception 'edit_window_closed'; end if;
  for v_item in select * from jsonb_array_elements(p_decisions) loop
    continue when v_item ->> 'decision' not in ('keep', 'change');
    select * into v_old from public.goals
     where id = (v_item ->> 'goal_id')::uuid and owner_id = v_user and space_id = p_space and month < p_month;
    continue when not found;
    select id into v_new from public.goals where kept_from = v_old.id and month = p_month and owner_id = v_user;
    if v_new is null then
      insert into public.goals (space_id, owner_id, month, pillar, title, why, target_value, target_unit, position, kept_from)
      values (p_space, v_user, p_month, v_old.pillar, v_old.title, v_old.why, v_old.target_value, v_old.target_unit, v_old.position, v_old.id)
      returning id into v_new;
      -- GOAL-REF: next month's copy keeps each action's daily target.
      insert into public.tasks (space_id, owner_id, goal_id, series_id, title, schedule, days, anchor, at_time, must, target, effective_from)
      select p_space, v_user, v_new, t.series_id, t.title, t.schedule, t.days, t.anchor, t.at_time, t.must, t.target, p_month
        from public.tasks t
       where t.goal_id = v_old.id and (t.effective_to is null or t.effective_to >= p_month - 1)
         and t.effective_from < p_month;
    end if;
    v_map := v_map || jsonb_build_object(v_old.id::text, v_new);
    v_new := null;
  end loop;
  return v_map;
end;
$$;

-- GOAL-REF: her daily target for one of her actions, any day of the month, like set_action_time (PLACE-ACTIONS): it
-- describes the action and counts toward nothing, so it applies from today to today's version and any later one.
-- Versions that already ended keep theirs. Built-in prayers have none. An empty target clears it.
create function public.set_action_target(p_task uuid, p_target text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_task public.tasks;
  v_today date;
  v_target text := private.action_target(p_target);
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v_task from public.tasks where id = p_task and owner_id = v_user and builtin is null;
  v_today := private.member_today(v_user);
  if v_task.id is null or coalesce(v_task.effective_to, v_today) < v_today then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  update public.tasks
     set target = v_target
   where owner_id = v_user
     and series_id = v_task.series_id
     and builtin is null
     and coalesce(effective_to, v_today) >= v_today;
  return v_target;
end;
$$;
revoke execute on function public.set_action_target(uuid, text) from public, anon;
grant execute on function public.set_action_target(uuid, text) to authenticated;
