-- QA-1e: Today offers "Your week is ready" only after a full week as a member (her first closed day on or before
-- the story's Monday). The test member is new, so give her one met day 14 days ago, for
-- e2e/weekly-story-member.spec.ts. Synthetic test member only (qa-e2e@example.test); the workflow refuses the
-- production project before this runs. Adds that day if it has no result yet; changes nothing else. Safe to run again.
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
  v_day date := (now() at time zone 'Africa/Lagos')::date - 14;
begin
  if v_email !~ '^qa-e2e(\+pr\d+)?@example\.test$' then raise exception 'Not a test member address'; end if;
  if v_user is null or v_space is null then raise exception 'Run setup-member first'; end if;
  insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
  values (v_space, v_user, v_day, 'met', 5, 5, 100, false, false)
  on conflict (space_id, user_id, day) do nothing;
end $$;
commit;
select 'Test member has a closed day two weeks ago' as done;
