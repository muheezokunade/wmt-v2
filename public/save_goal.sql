-- public.save_goal(p jsonb)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261206090000_goals.sql
--   20270111090000_action_amounts.sql
--   20270221810000_goal_ref_action_target.sql
--   20270221890000_excused_periods.sql
--   20270221920000_keep_excused.sql

CREATE OR REPLACE FUNCTION public.save_goal(p jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_fields jsonb;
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
        -- EXCUSED-2: "Excused-days action", set in place like the target.
        if v_action ? 'excused' and v_old.excused is distinct from coalesce((v_action ->> 'excused')::boolean, false) then
          update public.tasks set excused = coalesce((v_action ->> 'excused')::boolean, false)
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
    -- KEEP-EXCUSED: what the app sent. A new version is the old one with these changes (private.task_copy), so any
    -- field not sent (amount, daily target, the excused mark, or a later column) stays as it was.
    v_fields := jsonb_build_object(
      'title', btrim(v_action ->> 'title'),
      'schedule', coalesce(v_action ->> 'schedule', 'daily'),
      'days', (select jsonb_agg(d::smallint order by d::smallint) from jsonb_array_elements_text(case when jsonb_typeof(v_action -> 'days') = 'array' then v_action -> 'days' else '[]'::jsonb end) d),
      'anchor', coalesce(v_action ->> 'anchor', 'any_time'),
      'at_time', nullif(v_action ->> 'at_time', ''),
      'must', coalesce((v_action ->> 'must')::boolean, false));
    if nullif(v_action ->> 'amount', '') is not null then
      v_fields := v_fields || jsonb_build_object('amount', (v_action ->> 'amount')::smallint);
    end if;
    if v_action ? 'target' then
      v_fields := v_fields || jsonb_build_object('target', private.action_target(v_action ->> 'target'));
    end if;
    if v_action ? 'excused' then
      v_fields := v_fields || jsonb_build_object('excused', coalesce((v_action ->> 'excused')::boolean, false));
    end if;
    if not v_had_old then
      -- A new action: the table's own defaults for what isn't sent (amount: 1, by the tasks_amount trigger).
      v_old := jsonb_populate_record(null::public.tasks, jsonb_build_object(
        'space_id', v_space, 'owner_id', v_user, 'series_id', gen_random_uuid(), 'one_off', false, 'excused', false));
    end if;
    insert into public.tasks
    select c.* from private.task_copy(v_old, v_goal, v_start, v_fields) c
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
$function$;
