-- JANUARY-CHANGE: a change an admin approves reaches the month it's for, on goals kept from the month before.
-- Synthetic people, each with one December goal of one action; the real carry-on makes January's copy. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(23);

create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select (case when n = 10 then '3a4c0000-0000-4000-8000-0000000000f1' else '3a4c0000-0000-4000-8000-0000000000e' || n end)::uuid $$;
create function pg_temp.be(n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true) $$;
select pg_temp.at('2026-12-01 09:00+00');
insert into auth.users (id, email) select pg_temp.u(n), 'jc-' || n || '@example.test' from generate_series(1, 9) n union all select '3a4c0000-0000-4000-8000-0000000000f1'::uuid, 'jc-10@example.test';
insert into public.spaces (id, slug, name) values ('3a4c0000-0000-4000-8000-0000000000a1', 'jan-change', 'January change');
insert into public.space_settings (space_id, salah_built_in) values ('3a4c0000-0000-4000-8000-0000000000a1', false);
insert into public.memberships (space_id, user_id, created_at, role)
select '3a4c0000-0000-4000-8000-0000000000a1', pg_temp.u(n), '2026-12-01', (case when n = 8 then 'admin' else 'member' end)::public.space_role from generate_series(1, 10) n;
insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit, created_at)
select '3a4c0000-0000-4000-8000-0000000000a1', pg_temp.u(n), '2026-12-01', 'health', 'Walk', 30, 'walks', '2026-12-01' from generate_series(1, 10) n where n <> 8;
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, created_at)
select space_id, owner_id, id, 'Walk 20', '2026-12-01', '2026-12-01' from public.goals where space_id = '3a4c0000-0000-4000-8000-0000000000a1';

create function pg_temp.ask(n int, p_month date, p_kind text default 'edit') returns uuid language plpgsql as $$ begin
  perform pg_temp.be(n);
  return public.request_action_change((select t.id from public.tasks t join public.goals g on g.id = t.goal_id where t.owner_id = pg_temp.u(n) and g.month = p_month),
    p_kind, case when p_kind = 'edit' then '{"title": "Walk 10", "must": true}'::jsonb end, 'My knee needs shorter walks for now.');
end $$;
create function pg_temp.approve(n int) returns void language plpgsql as $$ begin
  perform pg_temp.be(8);
  perform public.decide_action_request((select id from public.action_requests where user_id = pg_temp.u(n) and status = 'waiting'), true, null);
end $$;
create function pg_temp.counts(n int, p_day date) returns text language sql as $$
  select coalesce(string_agg(title || case when must then ' MUST' else '' end, ', ' order by title), 'none') from private.tasks_on('3a4c0000-0000-4000-8000-0000000000a1', pg_temp.u(n), p_day) $$;
create function pg_temp.december(n int) returns text language sql as $$
  select string_agg(t.title || ' ' || t.effective_from || '..' || coalesce(t.effective_to::text, 'open'), ', ' order by t.effective_from)
    from public.tasks t join public.goals g on g.id = t.goal_id where t.owner_id = pg_temp.u(n) and g.month = '2026-12-01' $$;

-- An approved change makes its new action at the real now(), whatever the made-up day is. The carry-on leaves anything saved in the
-- 10 minutes before it (or the hour after) alone, so on a real 31 December or 31 January near noon it would skip these people.
create function pg_temp.settled() returns void language sql as $$
  update public.tasks set created_at = private.rules_now() - interval '1 day' where space_id = '3a4c0000-0000-4000-8000-0000000000a1' and created_at > '2026-12-01';
  update public.goals set created_at = private.rules_now() - interval '1 day' where space_id = '3a4c0000-0000-4000-8000-0000000000a1' and created_at > '2026-12-01' $$;

-- Asked in December. 1 approved on 30 Dec, 2 on 31 Dec before noon, 3 after it, 4 on 1 January, 5 a removal on 1 January.
select pg_temp.at('2026-12-28 09:00+00');
select pg_temp.ask(n, '2026-12-01', case when n = 5 then 'delete' else 'edit' end) from generate_series(1, 10) n where n not in (7, 8);
select pg_temp.at('2026-12-30 09:00+00'); select pg_temp.approve(1);
select pg_temp.at('2026-12-31 10:00+00'); select pg_temp.approve(2);
select pg_temp.at('2026-12-31 11:05+00'); select pg_temp.settled();
select private.carry_month('3a4c0000-0000-4000-8000-0000000000a1', pg_temp.u(n), private.rules_now()) from generate_series(1, 7) n;
select is((select count(*)::int from public.goals where space_id = '3a4c0000-0000-4000-8000-0000000000a1' and month = '2027-01-01' and kept_from is not null), 7, 'everyone''s goal carried on at noon');
select is(pg_temp.counts(1, '2027-01-01'), 'Walk 10 MUST', 'approved on 30 December: January has it');
select is(pg_temp.counts(2, '2027-01-01'), 'Walk 10 MUST', 'approved on the last morning: January has it');
select pg_temp.at('2026-12-31 13:00+00'); select pg_temp.approve(3);
select is(pg_temp.counts(3, '2026-12-31'), 'Walk 20', 'approved on the last afternoon: today counts as it was');
select is(pg_temp.counts(3, '2027-01-01'), 'Walk 10 MUST', 'and January has it');

-- 6 changes the action themself in the window; the older request no longer describes it.
update public.tasks t set title = 'Walk with Mum' from public.goals g where g.id = t.goal_id and g.month = '2027-01-01' and t.owner_id = pg_temp.u(6);
select throws_ok('select pg_temp.approve(6)', 'P0001', 'action_changed', 'an older request doesn''t overwrite their own change');
select is(pg_temp.counts(6, '2027-01-01'), 'Walk with Mum', 'which stays');

-- 9 drops the carried goal; 10 plans to drop it before anything was carried. Neither is brought back or told it changes.
create function pg_temp.drops(n int) returns void language plpgsql as $$ begin
  perform pg_temp.be(n);
  perform public.confirm_month_plan('3a4c0000-0000-4000-8000-0000000000a1', '2027-01-01',
    (select jsonb_agg(jsonb_build_object('goal_id', id, 'decision', 'drop')) from public.goals where owner_id = pg_temp.u(n) and month = '2026-12-01'));
end $$;
select pg_temp.drops(9), pg_temp.drops(10);
select throws_ok('select pg_temp.approve(9)', 'P0001', 'action_gone', 'a goal dropped from January isn''t changed by an older request');
select throws_ok('select pg_temp.approve(10)', 'P0001', 'action_gone', 'nor one left out before it was carried on');
select is(pg_temp.counts(9, '2027-01-01') || ', ' || pg_temp.counts(10, '2027-01-01'), 'none, none', 'both stay out');
select is((select count(*)::int from public.notifications where user_id in (pg_temp.u(9), pg_temp.u(10)) and dedupe_key like 'action-change-decided:%'), 0, 'and nobody is told otherwise');

select pg_temp.at('2027-01-01 08:00+00'); select pg_temp.approve(4); select pg_temp.approve(5);
select is(pg_temp.counts(4, '2027-01-01'), 'Walk 20', 'approved on 1 January: that day counts as it was');
select is(pg_temp.counts(4, '2027-01-02'), 'Walk 10 MUST', 'and the change counts from the 2nd, as they were told');
select is(pg_temp.december(4), 'Walk 20 2026-12-01..open', 'December stays as it was');
select is(pg_temp.counts(5, '2027-01-02'), 'none', 'a removal approved on 1 January stops from the 2nd');

-- 7 asks in January for a goal kept from December.
select pg_temp.at('2027-01-12 09:00+00'); select pg_temp.ask(7, '2027-01-01'); select pg_temp.approve(7);
select is(pg_temp.counts(7, '2027-01-12'), 'Walk 20', 'asked and approved in January: today as it was');
select is(pg_temp.counts(7, '2027-01-13'), 'Walk 10 MUST', 'tomorrow changed');
select is(pg_temp.december(7), 'Walk 20 2026-12-01..open', 'December untouched');
select is((select body from public.notifications where user_id = pg_temp.u(7) and dedupe_key like 'action-change-decided:%'), '"Walk 20" changes from Wed 13 Jan.', 'and that''s what they''re told');

-- A second change, then the next month end: February gets the newest.
select pg_temp.be(7);
select public.request_action_change((select t.id from public.tasks t join public.goals g on g.id = t.goal_id where t.owner_id = pg_temp.u(7) and g.month = '2027-01-01' and t.effective_to is null),
  'edit', '{"title": "Walk 5"}', 'My knee needs even shorter walks.') is not null;
select pg_temp.at('2027-01-20 09:00+00'); select pg_temp.approve(7);
select is(pg_temp.counts(7, '2027-01-21'), 'Walk 5 MUST', 'a second change in the same month counts too');
select pg_temp.at('2027-01-31 11:05+00'); select pg_temp.settled();
select private.carry_month('3a4c0000-0000-4000-8000-0000000000a1', pg_temp.u(7), private.rules_now());
select is(pg_temp.counts(7, '2027-02-01'), 'Walk 5 MUST', 'February carries it on');
select pg_temp.at('2027-02-10 09:00+00'); select pg_temp.be(7);
select public.request_action_change((select t.id from public.tasks t join public.goals g on g.id = t.goal_id where t.owner_id = pg_temp.u(7) and g.month = '2027-02-01'),
  'edit', '{"title": "Walk 40"}', 'My knee is well again, alhamdulillah.') is not null;
select pg_temp.approve(7);
select is(pg_temp.counts(7, '2027-02-11'), 'Walk 40 MUST', 'and February can change too');
select is(pg_temp.counts(7, '2027-02-10'), 'Walk 5 MUST', 'from its next day');
select * from finish();
rollback;
