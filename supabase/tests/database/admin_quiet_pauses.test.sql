-- ADMIN-QUIET (Reviewer, #830 28 Dec 00:20): the Members page's quiet skips both kinds of pause. Made-up members (a9e-*),
-- Wednesday 17 March 2027, 11am Lagos, nobody has ticked since joining on 1 February. Rolled back.
--   f: an admin's full pause today.    p: every action paused today, one request per action.
--   q: truly quiet.                    r: every action paused to the 15th, back yesterday (the 16th).
--   n: no actions at all, no pause.    o: one of two actions paused, one still open.
--   m: every action paused today, but missed three days last week.     a: the admin.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(15);

create function pg_temp.id(x text) returns uuid language sql immutable as $$ select ('a9e00000-0000-4000-8000-0000000000' || x)::uuid $$;
select set_config('wmt.test_now', '2027-03-01 08:00+00', true);
insert into auth.users (id, email) select pg_temp.id(x), 'a9e-' || x || '@example.test' from unnest(array['ea','ef','ec','e1','e2','eb','ed','ee']) x;
update public.profiles set first_name = 'Member', time_zone = 'Africa/Lagos'
 where id in (select pg_temp.id(x) from unnest(array['ea','ef','ec','e1','e2','eb','ed','ee']) x);
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), 'a9e-quiet', 'Sample Circle');
insert into public.space_settings (space_id) values (pg_temp.id('a1'));
insert into public.memberships (space_id, user_id, role, created_at)
select pg_temp.id('a1'), pg_temp.id(x), (case when x = 'ea' then 'admin' else 'member' end)::public.space_role, '2027-02-01 06:00+00'
  from unnest(array['ea','ef','ec','e1','e2','eb','ed','ee']) x;
-- ef = f, ec = p, e1 = q, e2 = r, eb = n (no goals), ed = o, ee = m.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select pg_temp.id('b' || substr(x, 2)), pg_temp.id('a1'), pg_temp.id(x), '2027-03-01', 'health', 'Goal', 30, 'days'
  from unnest(array['ef','ec','e1','e2','ed','ee']) x;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  (pg_temp.id('c1'), pg_temp.id('a1'), pg_temp.id('ef'), pg_temp.id('bf'), 'Walk', '2027-03-01'),
  (pg_temp.id('c2'), pg_temp.id('a1'), pg_temp.id('ec'), pg_temp.id('bc'), 'Walk', '2027-03-01'),
  (pg_temp.id('c3'), pg_temp.id('a1'), pg_temp.id('ec'), pg_temp.id('bc'), 'Read', '2027-03-01'),
  (pg_temp.id('c4'), pg_temp.id('a1'), pg_temp.id('e1'), pg_temp.id('b1'), 'Walk', '2027-03-01'),
  (pg_temp.id('c5'), pg_temp.id('a1'), pg_temp.id('e2'), pg_temp.id('b2'), 'Walk', '2027-03-01'),
  (pg_temp.id('c6'), pg_temp.id('a1'), pg_temp.id('ed'), pg_temp.id('bd'), 'Walk', '2027-03-01'),
  (pg_temp.id('c7'), pg_temp.id('a1'), pg_temp.id('ed'), pg_temp.id('bd'), 'Read', '2027-03-01'),
  (pg_temp.id('c8'), pg_temp.id('a1'), pg_temp.id('ee'), pg_temp.id('be'), 'Walk', '2027-03-01');
insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.id('a1'), pg_temp.id('ef'), '2027-03-15', '2027-03-21');
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, series_ids, reason, status, effective_from)
select pg_temp.id('a1'), t.owner_id, v.s, v.e, false, array[t.series_id], 'A made-up reason for these test days.', 'approved', v.s
  from public.tasks t
  join (values ('c2', date '2027-03-15', date '2027-03-21'), ('c3', '2027-03-15', '2027-03-21'),
               ('c5', '2027-03-09', '2027-03-15'), ('c6', '2027-03-15', '2027-03-21'),
               ('c8', '2027-03-15', '2027-03-21')) v (k, s, e) on t.id = pg_temp.id(v.k);
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
select pg_temp.id('a1'), pg_temp.id('ee'), d, 'missed', 1, 0, 0 from unnest(array[date '2027-03-11', '2027-03-12', '2027-03-13']) d;

select set_config('wmt.test_now', '2027-03-17 10:00+00', true);
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('ea'), 'role', 'authenticated')::text, true);
set local role authenticated;
create temp table rows as select x.value as m from jsonb_array_elements(public.admin_members(pg_temp.id('a1'))) x(value);
reset role;
create function pg_temp.row(p text) returns jsonb language sql as $$ select m from rows where m ->> 'user_id' = pg_temp.id(p)::text $$;
create function pg_temp.st(p text) returns text language sql as $$ select (pg_temp.row(p) ->> 'status') || ' ' || (pg_temp.row(p) ->> 'quiet_days') $$;

select is(pg_temp.st('ef'), 'paused 0', 'AQ-1: an admin''s full pause today: not quiet, no quiet days');
select is(pg_temp.st('ec'), 'paused 0', 'AQ-2: every action paused, one by one: the same');
select is(pg_temp.row('ef') ->> 'paused_until', '2027-03-21', 'AQ-3: the full pause''s row keeps "Paused to 21 Mar"');
select is(pg_temp.row('ec') -> 'nothing_to_tick' ->> 'why', 'paused', 'AQ-4: the other keeps "All actions paused"');
select is(pg_temp.st('e1'), 'quiet 44', 'AQ-5: truly quiet, as now');
select is(pg_temp.st('e2'), 'on_track 1', 'AQ-6: back yesterday: quiet counts from the day they came back, not their last tick');
select is(pg_temp.st('eb'), 'quiet 44', 'AQ-7: only pauses: no actions at all reads as now');
select is(pg_temp.st('ed'), 'quiet 44', 'AQ-8: never while one action is still open');
select is(pg_temp.st('ee'), 'at_risk 0', 'AQ-9: real misses still make them at risk, paused or not');
select is((select count(*)::int from rows where m ->> 'status' = 'quiet' and m ->> 'user_id' <> pg_temp.id('ea')::text), 3, 'AQ-10: the Quiet filter counts only the truly quiet (the admin, who hasn''t ticked either, aside)');
select is((select count(*)::int from rows where m ->> 'status' = 'quiet' and (m ->> 'quiet_days')::int >= 14 and m ->> 'user_id' <> pg_temp.id('ea')::text), 3,
  'AQ-11: and "quiet for 14 days or more" follows the same rule');
select is((select string_agg(m ->> 'status', ',') from (select m from rows) r where m ->> 'user_id' in (pg_temp.id('ef')::text, pg_temp.id('ec')::text)), 'paused,paused',
  'AQ-12: neither paused member is blocked for being away');

-- The helper on its own.
select is(private.back_from_pause_at(pg_temp.id('a1'), pg_temp.id('e2'), '2027-03-17'), '2027-03-15 23:00+00'::timestamptz,
  'AQ-13: back at the start of the 16th, Lagos');
select is(private.back_from_pause_at(pg_temp.id('a1'), pg_temp.id('e1'), '2027-03-17'), null::timestamptz, 'AQ-14: never paused: none');
select is(private.back_from_pause_at(pg_temp.id('a1'), pg_temp.id('ed'), '2027-03-25'), null::timestamptz,
  'AQ-15: a pause that left one action open never counted as away');

select * from finish();
rollback;
