-- JANUARY-CHANGE (Claude 9, #830, 23 Dec): an approved change reaches the month it's for.
--
-- A goal kept from December leaves December's copy of its action open, in the same series as January's. An edit approved
-- from 1 January on found December's first: that copy changed, January's didn't, and the member was told it had.
--   * Copies of a month that is over by the day the change starts are left alone. On the last day the old month still
--     takes the change, because the next month may yet be copied from it.
--   * What the member asked to change is compared with the copy that counts that day, so an older request no longer
--     overwrites a change they made themself in the month-end window.
--   * A goal they dropped from the new month isn't "changed" there: the admin reads that the action has ended.
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text, p_times integer) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> p_times then
    raise exception 'JANUARY-CHANGE: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $$;

select pg_temp.patch('private.apply_action_change(uuid,date)'::regprocedure,
  'and space_id = r.space_id', 'and space_id = r.space_id and goal_id = any (v_goals)', 5);

select pg_temp.patch('private.apply_action_change(uuid,date)'::regprocedure,
  '  v_touched integer := 0;
', '  v_goals uuid[];  -- JANUARY-CHANGE: their goals of the month of the day before p_from, and later
  v_touched integer := 0;
', 1);

select pg_temp.patch('private.apply_action_change(uuid,date)'::regprocedure,
  'where id = p_request for update;
', 'where id = p_request for update;
  select coalesce(array_agg(g.id), ''{}'') into v_goals from public.goals g
   where g.space_id = r.space_id and g.owner_id = r.user_id and g.month >= date_trunc(''month'', p_from - 1)::date
     -- A goal they''ve already left out of the new month stays out.
     and (g.month >= date_trunc(''month'', p_from)::date
          or exists (select 1 from public.goals n where n.kept_from = g.id and n.month = date_trunc(''month'', p_from)::date and n.dropped_from is null)
          or not (exists (select 1 from public.goals n where n.kept_from = g.id and n.month = date_trunc(''month'', p_from)::date)
                  or exists (select 1 from private.month_plans m where m.space_id = g.space_id and m.user_id = g.owner_id
                               and m.month = date_trunc(''month'', p_from)::date and m.planned_at is not null)));
', 1);

select pg_temp.patch('private.apply_action_change(uuid,date)'::regprocedure,
  '   order by effective_from limit 1;
', '   order by exists (select 1 from public.goals g where g.id = goal_id and g.month = date_trunc(''month'', p_from)::date) desc,
            effective_from limit 1;
', 1);

drop function pg_temp.patch(regprocedure, text, text, integer);
