-- D-21: the test member missed a day three days ago, with nothing owed for it, so the e2e can use
-- "I slept off" on it from Leave and grace. Synthetic test member only (qa-e2e@example.test); the
-- workflow refuses the production project before this runs. Adds a missed day if that day has no
-- result yet; changes nothing else and deletes nothing. Safe to run again.
\set ON_ERROR_STOP on
\if :{?email}
\else
  \set email 'qa-e2e@example.test'
\endif
begin;
select set_config('wmt.e2e_email', :'email', true);
do $$
declare
  v_email text := current_setting('wmt.e2e_email');
  v_user uuid := (select id from auth.users where email = v_email);
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_day date := (now() at time zone 'Africa/Lagos')::date - 3;
begin
  if v_email !~ '^qa-e2e(\+pr\d+)?@example\.test$' then raise exception 'Not a test member address'; end if;
  if v_user is null or v_space is null then raise exception 'Run setup-member first'; end if;
  insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
  select v_space, v_user, v_day, 'missed', count(*), 0, 0, coalesce(bool_or(t.must), false), false
    from private.tasks_on(v_space, v_user, v_day) t
  on conflict (space_id, user_id, day) do nothing;
end $$;
commit;
select 'Test member has a missed day for I slept off' as done;
