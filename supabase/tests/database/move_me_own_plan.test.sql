-- MOVE-ME-OWN-PLAN (#830, 24 Dec): "Move me" leaves the plan someone already has in v2 as it is, and counts the month they
-- paid for in the old app. Synthetic old-app data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(19);

-- N joined v2 in December, planned from 10 January, and their free days are over. F never used v2. T is on free days and paid
-- for December only. E joined on 30 December, set December goals, and moves on the morning of 1 January.
create temp table who (k text primary key, uid uuid, old uuid, email text);
insert into who select k, ('74000000-0000-4000-8000-0000000000' || k || '1')::uuid, ('74000000-0000-4000-8000-0000000000' || k || '2')::uuid,
                       'own-plan-' || k || '@example.test' from unnest(array['a', 'e', 'f', 'd']) k;   -- a is N, d is T
create function pg_temp.wmt() returns uuid language sql as $$ select id from public.spaces where slug = 'wmt' $$;
create function pg_temp.uid(p text) returns uuid language sql as $$ select uid from who where k = p $$;
insert into auth.users (id, email) select uid, email from who;
insert into public.profiles (id) select uid from who on conflict do nothing;
insert into public.memberships (space_id, user_id, role) select pg_temp.wmt(), uid, 'member' from who on conflict (user_id, space_id) do update set status = 'active';

create function pg_temp.own(p text, p_goal uuid, p_month date, p_title text, p_from date) returns void language sql as $$
  insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, position, created_at)
  values (p_goal, pg_temp.wmt(), pg_temp.uid(p), p_month, 'faith', p_title, 10, 'days', 0, now() - interval '1 day');
  insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, effective_from, created_at)
  values (pg_temp.wmt(), pg_temp.uid(p), p_goal, p_title || ': do it', 'daily', 'any_time', p_from, now() - interval '1 day') $$;
select pg_temp.own('a', '74000000-0000-4000-8000-0000000000a5', '2027-01-01', 'My January', '2027-01-10');
select pg_temp.own('d', '74000000-0000-4000-8000-0000000000d5', '2027-01-01', 'My month', '2027-01-20');
select pg_temp.own('e', '74000000-0000-4000-8000-0000000000e5', '2026-12-01', 'My December', '2026-12-30');
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at, grace_ends_at)
  select pg_temp.wmt(), pg_temp.uid(k), (select id from public.member_plans where space_id = pg_temp.wmt() and active order by created_at limit 1), st::public.subscription_status, t, g
    from (values ('a', 'past_due', '2027-01-20 09:00+00'::timestamptz, '2027-01-27 09:00+00'::timestamptz), ('d', 'trialing', '2027-01-29 09:00+00', null)) x(k, st, t, g);

-- The old app: a goal since December that never ends, one for January, ticks on 5 and 12 January, and payments.
insert into migration.old_users (id, email, is_active) select old, email, true from who;
insert into migration.old_user_profiles (user_id, display_name, gender) select old, 'Synthetic ' || k, 'male' from who;
insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date)
  select migration.stable_uuid('g1' || k), old, 'Learning', 'Old: read', '{}'::smallint[], '2026-12-01'::date, null::date from who union all
  select migration.stable_uuid('g2' || k), old, 'Health', 'Old: gym', '{}'::smallint[], '2027-01-01'::date, '2027-01-31'::date from who;
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at)
  select migration.stable_uuid('c' || k || d), migration.stable_uuid('g1' || k), old, d::date, true, (d || ' 18:00+00')::timestamptz from who, unnest(array['2027-01-05', '2027-01-12']) d where k <> 'e';
insert into migration.old_membership_payments (id, user_id, month_start, amount, confirmed, confirmed_at)
  select migration.stable_uuid('p' || k), old, case when k = 'd' then '2026-12-01'::date else '2027-01-01' end, 5000, true, '2026-12-31 10:00+00' from who;
insert into migration.old_streaks (user_id, streak_days, as_of) select old, 0, '2027-01-24' from who;

insert into public.move_requests (space_id, user_id, status, started_at, attempts) select pg_temp.wmt(), uid, 'moving', now(), 1 from who;
create function pg_temp.move(p text, p_cutover date) returns text language sql as $$
  select migration.move_one((select id from public.move_requests where user_id = pg_temp.uid(p)), p_cutover) ->> 'status' $$;
create function pg_temp.does(p text, p_day date) returns text language sql as $$
  select coalesce((select string_agg(t.title, ', ' order by t.title) from public.tasks t join public.goals g on g.id = t.goal_id
    where t.owner_id = pg_temp.uid(p) and g.month = date_trunc('month', p_day)::date and (g.dropped_from is null or p_day < g.dropped_from)
      and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)), 'nothing') $$;
create function pg_temp.goals(p text, p_month date) returns text language sql as $$
  select coalesce((select string_agg(g.title, ', ' order by g.title) from public.goals g
    where g.owner_id = pg_temp.uid(p) and g.month = p_month and g.dropped_from is null), 'none') $$;
create function pg_temp.fee(p text) returns text language sql as $$
  select s.status || ' ' || to_char(coalesce(s.current_period_end, s.trial_ends_at) at time zone 'Africa/Lagos', 'YYYY-MM-DD') from public.subscriptions s where s.user_id = pg_temp.uid(p) $$;

-- ---- At the month's turn: 1 January, 08:00
select set_config('wmt.test_now', '2027-01-01 07:00+00', true) is not null as clock \gset ignored_
select is(pg_temp.move('e', '2027-01-01'), 'moved', 'E moves on 1 January');
select is(pg_temp.goals('e', '2027-01-01'), 'My December', 'E: January holds only their own goal, carried from December');
select is(pg_temp.does('e', '2027-01-02'), 'My December: do it', 'E: and only its action');
select is(private.carry_goals(pg_temp.wmt(), pg_temp.uid('e'), '2026-12-01', '2027-01-01', '2027-01-01'), 0, 'E: the app has nothing more to carry over');

-- ---- 25 January
select set_config('wmt.test_now', '2027-01-25 10:00+00', true) is not null as clock \gset ignored_
select is(pg_temp.move('a', '2027-01-25'), 'moved', 'N moves, and every check matches');
select is(pg_temp.does('a', '2027-01-25'), 'My January: do it', 'N: only what they planned in v2 is theirs to do');
select is(pg_temp.goals('a', '2027-01-01'), 'My January', 'N: and no old goal stands beside it');
select is(pg_temp.does('a', '2027-01-05'), 'Old: gym, Old: read', 'N: the days before their own plan keep the old actions');
select is((select string_agg(to_char(d.day, 'DD Mon'), ', ' order by d.day) from public.task_days d where d.owner_id = pg_temp.uid('a') and d.done),
  '05 Jan', 'N: and the old ticks. From their own first day v2''s own count');
select is(private.carry_goals(pg_temp.wmt(), pg_temp.uid('a'), '2027-01-01', '2027-02-01', '2027-02-01'), 1, 'N: one goal goes on into February');
select is(pg_temp.goals('a', '2027-02-01'), 'My January', 'N: their own');
select is(pg_temp.fee('a'), 'active 2027-02-01', 'N: January was paid in the old app, so nothing is due before February');
select is((select details ->> 'was' from public.audit_log where action = 'subscription.paid_in_old_app' and target_id in (select id from public.subscriptions where user_id = pg_temp.uid('a'))),
  'past_due', 'N: the audit log says what it was before');

select is(pg_temp.move('d', '2027-01-25'), 'moved', 'T moves');
select is(pg_temp.fee('d'), 'trialing 2027-01-29', 'T: a month that is over changes nothing: the free days go on');

select is(pg_temp.move('f', '2027-01-25'), 'moved', 'F moves');
select is(pg_temp.does('f', '2027-01-25'), 'Old: gym, Old: read', 'F: a fresh account brings its old goals, as before');
select is(private.carry_goals(pg_temp.wmt(), pg_temp.uid('f'), '2027-01-01', '2027-02-01', '2027-02-01') > 0, true, 'F: and they go on into February');
select is(pg_temp.fee('f'), 'active 2027-02-01', 'F: and their paid month');

select * from finish();
rollback;
