-- GOAL-WINDOW-OWNER undo (20270223034000), by itself. Staging first; production only with Muheez. Run it before GOAL-STEPS' undo.
-- Kept: every goal, action, tick and day, and what members changed while it was open. Lost: the list of openings (the audit log
-- keeps who opened it and until when). A second run refuses ("found 0 times").
begin;

create function pg_temp.go_unpatch(p_fn regprocedure, p_new text, p_old text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_new, ''))) / greatest(length(p_new), 1);
begin
  if v_n <> 1 then
    raise exception 'GOAL-WINDOW-OWNER undo: % has changed (found % times): %', p_fn, v_n, left(p_new, 80);
  end if;
  execute replace(v_def, p_new, p_old);
end;
$$;

select pg_temp.go_unpatch('public.export_my_data()',
$n$  v_out := v_out || jsonb_build_object('goal_openings', (   -- GOAL-WINDOW-OWNER
    select coalesce(jsonb_agg(jsonb_build_object('space_id', o.space_id, 'opened_at', o.opened_at, 'until', o.until, 'closed_at', o.closed_at) order by o.opened_at), '[]'::jsonb)
      from private.goal_openings o where o.user_id = v_user));
  return v_out;
end;$n$,
$o$  return v_out;
end;$o$);
select pg_temp.go_unpatch('public.my_day(uuid)',
$n$and month = date_trunc('month', v_day)::date and (dropped_from is null or v_day < dropped_from)),$n$,
$o$and month = date_trunc('month', v_day)::date and dropped_from is null),$o$);
select pg_temp.go_unpatch('public.save_goal(jsonb)',
$n$private.plan_days(v_action, cardinality(v_keep) + 1))
        and (not v_action ? 'excused' or v_old.effective_from >= v_start or v_old.excused = coalesce((v_action ->> 'excused')::boolean, false));
      if v_same$n$,
$o$private.plan_days(v_action, cardinality(v_keep) + 1));
      if v_same$o$);
select pg_temp.go_unpatch('public.save_goal(jsonb)',
$n$    -- GOAL-WINDOW-OWNER: one that has done its days is over; sent with the others, it stays as it is.
    if not v_had_old and nullif(v_action ->> 'id', '') is not null then
      select t.id into v_new_id from public.tasks t
       where t.id = (v_action ->> 'id')::uuid and t.goal_id = v_goal and t.owner_id = v_user and t.for_days is not null and t.effective_to < v_start;
      if found then v_keep := v_keep || v_new_id; continue; end if;
      v_new_id := null;
    end if;
    if v_had_old then
      v_same :=$n$,
$o$    if v_had_old then
      v_same :=$o$);
select pg_temp.go_unpatch('public.request_action_change(uuid, text, jsonb, text, uuid)',
$n$  if private.goal_open_now(t.space_id, g.month, v_user) or   -- GOAL-WINDOW-OWNER
    $n$,
$o$  if private.goal_window_open(g.month, v_user) or$o$);
select pg_temp.go_unpatch('private.goal_change_starts(date, uuid)',
$n$  -- GOAL-WINDOW-OWNER: opened by the owner. From tomorrow, never a day that has begun.
  if private.goal_open_now((select g.space_id from public.goals g where g.id = p_goal and g.owner_id = v_user), p_month, v_user) then
    return private.member_today(v_user) + 1;
  end if;
  raise exception 'edit_window_closed';$n$,
$o$  raise exception 'edit_window_closed';$o$);

drop function public.my_goal_opening(uuid), public.goal_setting_openings(uuid), public.close_goal_setting(uuid, uuid),
  public.open_goal_setting(uuid, timestamptz, uuid), private.goal_open_now(uuid, date, uuid), private.goal_opened_until(uuid, uuid);
drop table private.goal_openings;
drop function pg_temp.go_unpatch(regprocedure, text, text);
commit;
notify pgrst, 'reload schema';
