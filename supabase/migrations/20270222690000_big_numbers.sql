-- BIG-NUMBERS (#830, 23 Dec, found by the UX Auditor): "300,000 steps in January", "save ₦500,000" and "each tick counts as
-- 10,000 steps" couldn't be saved.
--
-- * Target this month: up to 100,000,000 (was 100,000). Each tick counts as: up to 1,000,000 (was 1,000).
-- * tasks.amount was a smallint, which ends at 32,767, so it becomes an integer, and so does every place that read it as one.
-- * "Did this goal reach 80%?" multiplied two integers, which stops at 2,147,483,647: a target above 26,843,545, or progress
--   above 21,474,836, would have failed the whole month's recap and the year's Wrapped. Both now multiply as bigint.
-- * A month's progress is still sent as an integer. It can't fail either: past the top of an integer it stays at the top.
--
-- The amount's column is written again once (every row of tasks), with the table held while it is. No row's number changes.
-- Patched in place, so what other updates changed in these functions stays. If one isn't as expected, this stops.
--
-- Run while people use the app (Claude 1, #830, 24 Dec), so two more things:
-- * Both tables are taken together, and never waited for long while holding the other: a request holds tasks and then wants
--   goals, and each would wait for the other until the database cancels one, a member's tick or this update.
-- * At the end every open connection forgets its plans. They remember tasks_on's rows with the old type, and the ticks and
--   Todays sent over those connections would fail ("attribute 16 of type record has wrong type").
do $$
declare
  v_before text := current_setting('lock_timeout');
  v_until timestamptz := clock_timestamp() + interval '60 seconds';  -- then it stops, nothing done, and the release tries again later
begin
  loop
    begin
      perform set_config('lock_timeout', '2s', true);     -- nothing is held yet; but everyone who asks after this waits behind it
      lock table public.tasks in access exclusive mode;
      lock table public.goals in access exclusive mode nowait;  -- at once, or let go: someone may hold it and be waiting for us
      exit;
    exception when lock_not_available then             -- lets go of both; those waiting go first
      if clock_timestamp() > v_until then raise exception 'BIG-NUMBERS: goals and tasks stayed in use too long; run this update again'; end if;
      perform pg_sleep(0.1);
    end;
  end loop;
  perform set_config('lock_timeout', v_before, true);
end $$;

alter table public.goals
  drop constraint goals_target_value_check,
  add constraint goals_target_value_check check (target_value between 1 and 100000000);

alter table public.tasks
  drop constraint tasks_amount_check,
  alter column amount type integer,
  add constraint tasks_amount_check check (amount between 1 and 1000000);

create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text, p_times integer) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> p_times then
    raise exception 'BIG-NUMBERS: % has changed; update this migration (%)', p_fn, p_old;
  end if;
  execute replace(def, p_old, p_new);
end $$;

-- Writing it: a goal, new actions on a goal, and an approved change.
select pg_temp.patch('public.save_goal(jsonb)', '(v_action ->> ''amount'')::smallint', '(v_action ->> ''amount'')::integer', 2);
select pg_temp.patch('public.add_goal_actions(uuid, jsonb)', 'nullif(a ->> ''amount'', '''')::smallint', 'nullif(a ->> ''amount'', '''')::integer', 1);
select pg_temp.patch('private.apply_action_change(uuid, date)', '(r.after ->> ''amount'')::smallint', '(r.after ->> ''amount'')::integer', 2);
select pg_temp.patch('private.action_after(jsonb, jsonb)', 'v_amount not between 1 and 1000 or', 'v_amount not between 1 and 1000000 or', 1);

-- Reading it: the month's progress, and who reached 80%.
select pg_temp.patch('public.my_goal_progress(uuid, date)',
  'coalesce(sum(t.amount) filter (where d.task_id is not null), 0)::integer',
  'least(coalesce(sum(t.amount) filter (where d.task_id is not null), 0), 2147483647)::integer', 1);
select pg_temp.patch('public.month_recap(uuid, date)',
  'coalesce(p.ticks, 0) * 100 >= 80 * g.target_value', 'coalesce(p.ticks, 0)::bigint * 100 >= 80::bigint * g.target_value', 1);
select pg_temp.patch('public.wrapped(uuid, integer)',
  'p.goal_id = g.id), 0) * 100 >= 80 * g.target_value', 'p.goal_id = g.id), 0)::bigint * 100 >= 80::bigint * g.target_value', 1);

drop function pg_temp.patch(regprocedure, text, text, integer);

-- A change to any schema makes every connection plan afresh, from its next request on. Changing a table's column doesn't, for
-- a query that reads the table only through a function.
create schema big_numbers_plan_again;
drop schema big_numbers_plan_again;
