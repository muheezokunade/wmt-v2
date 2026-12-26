-- COACH-WALK, staging only: walk.mjs refuses production before it runs this. Only qa-coach+<run>…@example.test addresses are touched.
--   psql "$DB_URL" -v email=qa-coach+12a1@example.test -v name='Coach walk a' -v listed=true -f scripts/staging/coach-walk/people.sql
-- A made-up member of WMT who has finished joining, with one goal this month. listed: put on the coach's list too.
\set ON_ERROR_STOP on
begin;
select set_config('wmt.walk_email', :'email', true), set_config('wmt.walk_name', :'name', true), set_config('wmt.walk_listed', :'listed', true) \gset x_
do $$
declare
  v_email text := current_setting('wmt.walk_email');
  v_user uuid := (select id from auth.users where email = v_email);
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_goal uuid;
begin
  if v_email !~ '^qa-coach\+\d+[a-z]\d*@example\.test$' then raise exception 'Not a coach walk address'; end if;
  if v_user is null or v_space is null then raise exception 'The account or the WMT Space is missing'; end if;
  update public.profiles set first_name = current_setting('wmt.walk_name'), gender = coalesce(gender, 'brother'), time_zone = 'Africa/Lagos',
         adult_confirmed_at = coalesce(adult_confirmed_at, now()), family_visibility_at = coalesce(family_visibility_at, now()) where id = v_user;
  insert into public.memberships (space_id, user_id, role, status) values (v_space, v_user, 'member', 'active') on conflict (user_id, space_id) do update set status = 'active';
  update public.memberships set family_visibility_at = coalesce(family_visibility_at, now()) where space_id = v_space and user_id = v_user;
  insert into public.onboarding (space_id, user_id, step, completed_at) values (v_space, v_user, 6, now()) on conflict (space_id, user_id) do update set step = 6, completed_at = now();
  insert into public.covenant_acceptances (space_id, user_id, version) values (v_space, v_user, private.covenant_version()) on conflict do nothing;
  insert into public.goals (space_id, owner_id, month, pillar, title, why, target_value, target_unit)
  values (v_space, v_user, date_trunc('month', v_today)::date, 'health', 'Walk every day', 'Test goal', 30, 'days') returning id into v_goal;
  insert into public.tasks (space_id, owner_id, goal_id, title, anchor, must, effective_from) values (v_space, v_user, v_goal, 'Walk for 10 minutes', 'evening', false, v_today + 1);
  if current_setting('wmt.walk_listed')::boolean then insert into private.coach_people (user_id) values (v_user) on conflict do nothing; end if;
end $$;
commit;
