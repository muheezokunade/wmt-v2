-- GOAL-STEPS undo (20270223033000), by itself. Staging first; production only with Muheez, and with VITE_GOAL_STEPS off.
-- Kept: every goal, action, tick and date. Lost: that an action was for a number of days or follows another, its place in the list,
-- and that a target is worked out (the number stays). An action that ends early stays ended, as one that was removed does.
-- One that ends on the month's last day would be carried into the next month as an all-month one: the count below says how many.
-- A second run refuses ("found 0 times").
begin;

do $$
declare v_until timestamptz := clock_timestamp() + interval '60 seconds';
begin
  loop
    begin
      perform set_config('lock_timeout', '2s', true);
      lock table public.tasks in access exclusive mode;
      lock table public.goals in access exclusive mode nowait;
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_until then raise exception 'GOAL-STEPS undo: the tables stayed in use too long; run it again'; end if;
      perform pg_sleep(0.1);
    end;
  end loop;
end $$;

create function pg_temp.gs_unpatch(p_fn regprocedure, p_new text, p_old text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_new, ''))) / greatest(length(p_new), 1);
begin
  if v_n <> 1 then
    raise exception 'GOAL-STEPS undo: % has changed (found % times): %', p_fn, v_n, left(p_new, 80);
  end if;
  execute replace(v_def, p_new, p_old);
end;
$$;

select pg_temp.gs_unpatch('public.my_day(uuid)',
$n$                left join public.task_days d on d.task_id = t.id and d.day = v_day)
  ) || coalesce((select jsonb_build_object('up_next', jsonb_build_object('id', t.id, 'title', t.title, 'day', t.effective_from))   -- GOAL-STEPS
                   from public.tasks t join public.goals g on g.id = t.goal_id
                  where t.space_id = p_space and t.owner_id = v_user and t.after_series is not null and t.effective_from > v_day
                    and g.month = date_trunc('month', v_day)::date and g.dropped_from is null and t.effective_from < v_next
                    and (t.for_days is not null or t.effective_to is null)
                    and not exists (select 1 from public.tasks e where e.goal_id = t.goal_id and e.series_id = t.series_id and e.effective_from < t.effective_from)
                  order by t.effective_from, t.step, t.title limit 1), '{}'::jsonb);
end;$n$,
$o$                left join public.task_days d on d.task_id = t.id and d.day = v_day)
  );
end;$o$);
select pg_temp.gs_unpatch('private.rules_accepted()',
$n$and first_day is null;
  if found then perform private.plan_first_day(new.space_id, new.user_id, private.member_date(new.space_id, new.user_id) + 1); end if;   -- GOAL-STEPS
  return null;$n$,
$o$and first_day is null;
  return null;$o$);
select pg_temp.gs_unpatch('private.nothing_to_tick(uuid, uuid, date)',
$n$g.month >= date_trunc('month', p_day)::date and g.dropped_from is null
                                      and t.effective_from < (g.month + interval '1 month')::date));   -- GOAL-STEPS$n$,
$o$g.month >= date_trunc('month', p_day)::date and g.dropped_from is null));$o$);
select pg_temp.gs_unpatch('public.my_excused_actions()',
$n$     and (t.effective_to is null or t.for_days is not null
$n$,
$o$     and (t.effective_to is null
$o$);
select pg_temp.gs_unpatch('public.confirm_month_plan(uuid, date, jsonb)',
$n$                           and r.kind = 'delete' and r.status = 'approved' and r.effective_from = t.effective_to + 1);
      perform private.plan_dates(v_new, p_month);   -- GOAL-STEPS
$n$,
$o$                           and r.kind = 'delete' and r.status = 'approved' and r.effective_from = t.effective_to + 1);
$o$);
select pg_temp.gs_unpatch('public.confirm_month_plan(uuid, date, jsonb)',
$n$       where t.goal_id = v_old.id and t.for_days is null and (t.effective_to is null$n$,
$o$       where t.goal_id = v_old.id and (t.effective_to is null$o$);
select pg_temp.gs_unpatch('public.confirm_month_plan(uuid, date, jsonb)',
$n$v_old.target_value, v_old.target_unit, v_old.target_auto, v_old.position, v_old.id)$n$,
$o$v_old.target_value, v_old.target_unit, v_old.position, v_old.id)$o$);
select pg_temp.gs_unpatch('public.confirm_month_plan(uuid, date, jsonb)',
$n$target_value, target_unit, target_auto, position, kept_from)$n$,
$o$target_value, target_unit, position, kept_from)$o$);
select pg_temp.gs_unpatch('public.confirm_month_plan(uuid, date, jsonb)',
$n$    continue when not found or private.plan_is_over(v_old.id);   -- GOAL-STEPS
$n$,
$o$    continue when not found;
$o$);
select pg_temp.gs_unpatch('private.carry_goals(uuid, uuid, date, date, date)',
$n$    perform private.plan_dates(v_new, p_start);   -- GOAL-STEPS: a worked-out target, for the new month
    v_count := v_count + 1;$n$,
$o$    v_count := v_count + 1;$o$);
select pg_temp.gs_unpatch('private.carry_goals(uuid, uuid, date, date, date)',
$n$     where t.goal_id = v_old.id and t.for_days is null and (t.effective_to is null$n$,
$o$     where t.goal_id = v_old.id and (t.effective_to is null$o$);
select pg_temp.gs_unpatch('private.carry_goals(uuid, uuid, date, date, date)',
$n$v_old.target_value, v_old.target_unit, v_old.target_auto, v_old.position, v_old.id)$n$,
$o$v_old.target_value, v_old.target_unit, v_old.position, v_old.id)$o$);
select pg_temp.gs_unpatch('private.carry_goals(uuid, uuid, date, date, date)',
$n$target_value, target_unit, target_auto, position, kept_from)$n$,
$o$target_value, target_unit, position, kept_from)$o$);
select pg_temp.gs_unpatch('private.carry_goals(uuid, uuid, date, date, date)',
$n$                where g.space_id = p_space and g.owner_id = p_user and g.month = p_from and g.dropped_from is null
                  and not private.plan_is_over(g.id)   -- GOAL-STEPS
$n$,
$o$                where g.space_id = p_space and g.owner_id = p_user and g.month = p_from and g.dropped_from is null
$o$);
select pg_temp.gs_unpatch('private.apply_action_change(uuid, date)',
$n$  if v_touched = 0 then raise exception 'action_gone' using errcode = 'P0001'; end if;
  foreach v_goal in array v_goals loop   -- GOAL-STEPS
    perform private.plan_mend(v_goal, v_links -> v_goal::text, p_from);
    perform private.plan_dates(v_goal, p_from);
  end loop;
end;$n$,
$o$  if v_touched = 0 then raise exception 'action_gone' using errcode = 'P0001'; end if;
end;$o$);
select pg_temp.gs_unpatch('private.apply_action_change(uuid, date)',
$n$v_cur.excused,
              v_cur.for_days, v_cur.after_series, v_cur.step, p_from, v_cur.effective_to);$n$,
$o$v_cur.excused, p_from, v_cur.effective_to);$o$);
select pg_temp.gs_unpatch('private.apply_action_change(uuid, date)',
$n$                                target, excused, for_days, after_series, step, effective_from, effective_to)$n$,
$o$                                target, excused, effective_from, effective_to)$o$);
select pg_temp.gs_unpatch('private.apply_action_change(uuid, date)',
$n$      update public.tasks set effective_to = p_from - 1, for_days = null where id = v_cur.id;$n$,
$o$      update public.tasks set effective_to = p_from - 1 where id = v_cur.id;$o$);
select pg_temp.gs_unpatch('private.apply_action_change(uuid, date)',
$n$    update public.tasks set effective_to = p_from - 1, for_days = null
     where$n$,
$o$    update public.tasks set effective_to = p_from - 1
     where$o$);
select pg_temp.gs_unpatch('private.apply_action_change(uuid, date)',
$n$  select jsonb_object_agg(x, private.plan_links(x)) into v_links from unnest(v_goals) x;   -- GOAL-STEPS
  if r.kind = 'delete' then
$n$,
$o$  if r.kind = 'delete' then
$o$);
select pg_temp.gs_unpatch('private.apply_action_change(uuid, date)',
$n$  v_n integer;
  v_links jsonb;   -- GOAL-STEPS
  v_goal uuid;
begin$n$,
$o$  v_n integer;
begin$o$);
select pg_temp.gs_unpatch('public.add_goal_actions(uuid, jsonb)',
$n$  perform private.plan_save(g.id, p_actions, v_ids, v_start,   -- GOAL-STEPS: after the ones there are
    (select max(t.step)::integer from public.tasks t where t.goal_id = g.id), private.plan_links(g.id));
  return v_ids;
end;$n$,
$o$  return v_ids;
end;$o$);
select pg_temp.gs_unpatch('public.add_goal_actions(uuid, jsonb)',
$n$            coalesce((a ->> 'excused')::boolean, false),
            private.plan_days(a, cardinality(v_ids) + 1),   -- GOAL-STEPS
            v_start)$n$,
$o$            coalesce((a ->> 'excused')::boolean, false),
            v_start)$o$);
select pg_temp.gs_unpatch('public.add_goal_actions(uuid, jsonb)',
$n$must, amount, target, excused, for_days, effective_from)$n$,
$o$must, amount, target, excused, effective_from)$o$);
select pg_temp.gs_unpatch('public.save_goal(jsonb)',
$n$  update public.tasks set effective_to = v_start - 1, for_days = null
   where goal_id = v_goal and owner_id = v_user and not (id = any (v_keep))
     and effective_from < v_start and (effective_to is null or effective_to >= v_start)
     and (v_steps or for_days is null or effective_to >= (v_month + interval '1 month')::date - 1);

  perform private.plan_save(v_goal, p -> 'actions', v_keep, v_start, case when v_steps then 0 end, v_links);   -- GOAL-STEPS
  return v_goal;
end;$n$,
$o$  update public.tasks set effective_to = v_start - 1
   where goal_id = v_goal and owner_id = v_user and not (id = any (v_keep))
     and effective_from < v_start and (effective_to is null or effective_to >= v_start);

  return v_goal;
end;$o$);
select pg_temp.gs_unpatch('public.save_goal(jsonb)',
$n$     and ((v_steps and x.for_days is not null)   -- GOAL-STEPS: this app shows an action that ends early
          or coalesce(x.effective_to, 'infinity') >= (v_month$n$,
$o$     and (coalesce(x.effective_to, 'infinity') >= (v_month$o$);
select pg_temp.gs_unpatch('public.save_goal(jsonb)',
$n$target = c.target, excused = c.excused,
             for_days = c.for_days, after_series = c.after_series, step = c.step,$n$,
$o$target = c.target, excused = c.excused,$o$);
select pg_temp.gs_unpatch('public.save_goal(jsonb)',
$n$    v_fields := v_fields || jsonb_build_object(   -- GOAL-STEPS: what isn't sent stays
      'for_days', case when v_action ? 'for_days' then private.plan_days(v_action, cardinality(v_keep) + 1) when v_had_old then v_old.for_days end,
      'after_series', case when v_had_old then v_old.after_series end, 'step', case when v_had_old then v_old.step end);
    if not v_had_old then
      -- A new action$n$,
$o$    if not v_had_old then
      -- A new action$o$);
select pg_temp.gs_unpatch('public.save_goal(jsonb)',
$n$        update public.tasks set effective_to = v_start - 1, for_days = null where id = v_old.id;$n$,
$o$        update public.tasks set effective_to = v_start - 1 where id = v_old.id;$o$);
select pg_temp.gs_unpatch('public.save_goal(jsonb)',
$n$or v_old.amount = (v_action ->> 'amount')::integer)
        and (not v_action ? 'for_days' or v_old.for_days is not distinct from private.plan_days(v_action, cardinality(v_keep) + 1));$n$,
$o$or v_old.amount = (v_action ->> 'amount')::integer);$o$);
select pg_temp.gs_unpatch('public.save_goal(jsonb)',
$n$           target_value = case when v_auto then target_value else (p ->> 'target_value')::integer end,
           target_auto = v_auto,$n$,
$o$           target_value = (p ->> 'target_value')::integer,$o$);
select pg_temp.gs_unpatch('public.save_goal(jsonb)',
$n$            case when v_auto then 1 else (p ->> 'target_value')::integer end, v_auto, btrim(p ->> 'target_unit'),$n$,
$o$            (p ->> 'target_value')::integer, btrim(p ->> 'target_unit'),$o$);
select pg_temp.gs_unpatch('public.save_goal(jsonb)',
$n$title, why, target_value, target_auto, target_unit, position)$n$,
$o$title, why, target_value, target_unit, position)$o$);
select pg_temp.gs_unpatch('public.save_goal(jsonb)',
$n$  v_start := private.goal_change_starts(v_month, case when not v_again then v_goal end);
  -- GOAL-STEPS: an app that doesn't know the worked-out target leaves it on, unless it sends another.
  v_auto := case when p ? 'target_auto' then coalesce((p ->> 'target_auto')::boolean, false)
                 else coalesce((select g.target_auto and g.target_value = (p ->> 'target_value')::integer and g.target_unit = btrim(p ->> 'target_unit')
                                  from public.goals g where g.id = v_goal), false) end;
  if v_auto and nullif(btrim(p ->> 'target_unit'), '') is null then p := p || '{"target_unit": "actions"}'::jsonb; end if;
  v_links := private.plan_links(v_goal);
$n$,
$o$  v_start := private.goal_change_starts(v_month, case when not v_again then v_goal end);
$o$);
select pg_temp.gs_unpatch('public.save_goal(jsonb)',
$n$  v_again boolean := false;
  v_steps boolean := coalesce((p ->> 'steps')::boolean, false);   -- GOAL-STEPS: the list is whole
  v_auto boolean;
  v_links jsonb;
begin$n$,
$o$  v_again boolean := false;
begin$o$);
select pg_temp.gs_unpatch('private.task_copy(public.tasks, uuid, date, jsonb)',
$n$'effective_to', null, 'created_at', now(), 'for_days', null, 'after_series', null,$n$,
$o$'effective_to', null, 'created_at', now(),$o$);

select count(*) filter (where t.for_days is not null) as with_days, count(*) filter (where t.after_series is not null) as following,
       count(*) filter (where t.for_days is not null and t.effective_to >= (g.month + interval '1 month')::date - 1) as would_be_carried
  from public.tasks t join public.goals g on g.id = t.goal_id;

drop function private.plan_first_day(uuid, uuid, date), private.plan_save(uuid, jsonb, uuid[], date, integer, jsonb),
  private.plan_mend(uuid, jsonb, date), private.plan_dates(uuid, date, uuid[]), private.plan_links(uuid), private.plan_days(jsonb, integer),
  private.plan_is_over(uuid), private.falls_on(public.task_schedule, smallint[], date);
alter table public.tasks drop column for_days, drop column after_series, drop column step;
alter table public.goals drop column target_auto;
drop function pg_temp.gs_unpatch(regprocedure, text, text);
commit;
notify pgrst, 'reload schema';
