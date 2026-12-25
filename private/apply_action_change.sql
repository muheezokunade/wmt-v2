-- private.apply_action_change(p_request uuid, p_from date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222000000_action_requests.sql
--   20270222680000_january_change.sql
--   20270222690000_big_numbers.sql

CREATE OR REPLACE FUNCTION private.apply_action_change(p_request uuid, p_from date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.action_requests;
  v_cur public.tasks;
  v_goals uuid[];  -- JANUARY-CHANGE: their goals of the month of the day before p_from, and later
  v_touched integer := 0;
  v_n integer;
begin
  select * into r from public.action_requests where id = p_request for update;
  select coalesce(array_agg(g.id), '{}') into v_goals from public.goals g
   where g.space_id = r.space_id and g.owner_id = r.user_id and g.month >= date_trunc('month', p_from - 1)::date
     -- A goal they've already left out of the new month stays out.
     and (g.month >= date_trunc('month', p_from)::date
          or exists (select 1 from public.goals n where n.kept_from = g.id and n.month = date_trunc('month', p_from)::date and n.dropped_from is null)
          or not (exists (select 1 from public.goals n where n.kept_from = g.id and n.month = date_trunc('month', p_from)::date)
                  or exists (select 1 from private.month_plans m where m.space_id = g.space_id and m.user_id = g.owner_id
                               and m.month = date_trunc('month', p_from)::date and m.planned_at is not null)));
  -- The version that would count tomorrow (or the first one after, if tomorrow it has none yet).
  select * into v_cur from public.tasks
   where series_id = r.series_id and owner_id = r.user_id and space_id = r.space_id and goal_id = any (v_goals) and builtin is null
     and coalesce(effective_to, p_from) >= p_from
   order by exists (select 1 from public.goals g where g.id = goal_id and g.month = date_trunc('month', p_from)::date) desc,
            effective_from limit 1;
  if v_cur.id is null then raise exception 'action_gone' using errcode = 'P0001'; end if;
  -- She changed it herself since (in the month-end window): the request no longer describes it.
  if private.action_snapshot(v_cur) is distinct from r.before then raise exception 'action_changed' using errcode = 'P0001'; end if;

  if r.kind = 'delete' then
    delete from public.tasks
     where series_id = r.series_id and owner_id = r.user_id and space_id = r.space_id and goal_id = any (v_goals) and effective_from >= p_from;
    get diagnostics v_n = row_count; v_touched := v_touched + v_n;
    update public.tasks set effective_to = p_from - 1
     where series_id = r.series_id and owner_id = r.user_id and space_id = r.space_id and goal_id = any (v_goals)
       and effective_from < p_from and coalesce(effective_to, p_from) >= p_from;
    get diagnostics v_n = row_count; v_touched := v_touched + v_n;
  else
    -- Versions that haven't started: edited in place.
    update public.tasks
       set title = r.after ->> 'title',
           schedule = (r.after ->> 'schedule')::public.task_schedule,
           days = case when r.after -> 'days' = 'null'::jsonb then null
                       else (select array_agg(d::smallint order by d::smallint) from jsonb_array_elements_text(r.after -> 'days') d) end,
           anchor = (r.after ->> 'anchor')::public.time_anchor,
           at_time = nullif(r.after ->> 'at_time', '')::time,
           must = (r.after ->> 'must')::boolean,
           amount = (r.after ->> 'amount')::integer,
           target = r.after ->> 'target'
     where series_id = r.series_id and owner_id = r.user_id and space_id = r.space_id and goal_id = any (v_goals) and effective_from >= p_from;
    get diagnostics v_n = row_count; v_touched := v_touched + v_n;
    -- The version counting today: it ends today, and a new one starts tomorrow until the same end.
    select * into v_cur from public.tasks
     where series_id = r.series_id and owner_id = r.user_id and space_id = r.space_id and goal_id = any (v_goals)
       and effective_from < p_from and coalesce(effective_to, p_from) >= p_from;
    if v_cur.id is not null then
      update public.tasks set effective_to = p_from - 1 where id = v_cur.id;
      insert into public.tasks (space_id, owner_id, goal_id, series_id, title, schedule, days, anchor, at_time, must, amount,
                                target, excused, effective_from, effective_to)
      values (v_cur.space_id, v_cur.owner_id, v_cur.goal_id, v_cur.series_id, r.after ->> 'title',
              (r.after ->> 'schedule')::public.task_schedule,
              case when r.after -> 'days' = 'null'::jsonb then null
                   else (select array_agg(d::smallint order by d::smallint) from jsonb_array_elements_text(r.after -> 'days') d) end,
              (r.after ->> 'anchor')::public.time_anchor, nullif(r.after ->> 'at_time', '')::time, (r.after ->> 'must')::boolean,
              (r.after ->> 'amount')::integer, r.after ->> 'target', v_cur.excused, p_from, v_cur.effective_to);
      v_touched := v_touched + 1;
    end if;
  end if;
  if v_touched = 0 then raise exception 'action_gone' using errcode = 'P0001'; end if;
end;
$function$;
