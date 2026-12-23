-- 20270222710000 LEADERBOARD: everyone in the group, and only what the page shows. Made-up people.
-- Now is Wed 23 Dec 2026, 5pm UTC: 6pm in Lagos, noon in Toronto.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(39);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$ select ('71000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
set local session_replication_role = replica; -- the rows as they'd stand; their own rules are tested elsewhere
insert into auth.users (id, email) select pg_temp.u(n), 'board-' || n || '@example.test' from generate_series(1, 15) n;
insert into public.spaces (id, slug, name) values (pg_temp.u(101), 'board', 'BOARD, disposable'), (pg_temp.u(102), 'board-2', 'BOARD 2, disposable');
insert into public.space_settings (space_id) values (pg_temp.u(101)), (pg_temp.u(102));
update public.space_settings set salah_built_in = true, use_member_time_zone = true, daily_standard_pct = 80 where space_id = pg_temp.u(101);
insert into public.profiles (id, first_name, gender, time_zone, leaderboard_hidden)
  select pg_temp.u(n), name, 'sister', tz, hidden from (values
    (1, 'Aisha', 'Africa/Lagos', false), (2, 'Bilal', 'Africa/Lagos', false), (3, 'Cala', 'America/Toronto', false),
    (4, 'Dawud', 'Africa/Lagos', false), (5, 'Esther', 'Africa/Lagos', false), (6, 'Farida', 'Africa/Lagos', false),
    (7, 'Aaliyah', 'Africa/Lagos', true), (8, 'Other', 'Africa/Lagos', false), (9, 'Gone', 'Africa/Lagos', false),
    (10, 'Jamal', 'Africa/Lagos', false), (11, 'Kabir', 'Africa/Lagos', false), (12, 'Latif', 'Africa/Lagos', false),
    (13, 'Musa', 'Africa/Lagos', false), (14, 'Nana', 'Africa/Lagos', false), (15, 'Omar', 'Africa/Lagos', false)) v(n, name, tz, hidden)
  on conflict (id) do update set first_name = excluded.first_name, gender = excluded.gender, time_zone = excluded.time_zone, leaderboard_hidden = excluded.leaderboard_hidden;
insert into public.memberships (space_id, user_id, status, created_at)
  select pg_temp.u(case n when 8 then 102 else 101 end), pg_temp.u(n), case n when 9 then 'left' else 'active' end, '2026-11-01' from generate_series(1, 15) n
  on conflict do nothing;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
  select pg_temp.u(200 + n), pg_temp.u(case n when 8 then 102 else 101 end), pg_temp.u(n), '2026-12-01', 'health', 'Goal ' || n, 30, 'days' from generate_series(1, 15) n where n <> 12;
-- Two actions each: 300 + n and 400 + n. Farida has a third she has marked for her excused days.
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, anchor, amount, effective_from)
  select pg_temp.u(k + n), pg_temp.u(case n when 8 then 102 else 101 end), pg_temp.u(n), pg_temp.u(200 + n), pg_temp.u(k + n), 'Action ' || k, 'daily', 'any_time', 1, '2026-12-01'
    from generate_series(1, 15) n, (values (300), (400)) v(k) where n <> 12;
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, anchor, excused, amount, effective_from) values
  (pg_temp.u(506), pg_temp.u(101), pg_temp.u(6), pg_temp.u(206), pg_temp.u(506), 'Marked', 'daily', 'any_time', true, 1, '2026-12-01');
-- Things that must not count for Aisha: an ended action, a dropped goal, last month, only on weekends (Wednesday today).
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, dropped_from) values
  (pg_temp.u(601), pg_temp.u(101), pg_temp.u(1), '2026-12-01', 'work', 'Dropped', 30, 'days', '2026-12-10'),
  (pg_temp.u(602), pg_temp.u(101), pg_temp.u(1), '2026-11-01', 'work', 'Last month', 30, 'days', null);
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, days, anchor, amount, effective_from, effective_to) values
  (pg_temp.u(611), pg_temp.u(101), pg_temp.u(1), pg_temp.u(601), pg_temp.u(611), 'Dropped', 'daily', null, 'any_time', 1, '2026-12-01', null),
  (pg_temp.u(612), pg_temp.u(101), pg_temp.u(1), pg_temp.u(602), pg_temp.u(612), 'November', 'daily', null, 'any_time', 1, '2026-11-01', null),
  (pg_temp.u(613), pg_temp.u(101), pg_temp.u(1), pg_temp.u(201), pg_temp.u(613), 'Ended', 'daily', null, 'any_time', 1, '2026-12-01', '2026-12-20'),
  (pg_temp.u(614), pg_temp.u(101), pg_temp.u(1), pg_temp.u(201), pg_temp.u(614), 'Weekend', 'days', '{0,6}', 'any_time', 1, '2026-12-01', null);
-- Musa also has a built-in prayer.
insert into public.tasks (id, space_id, owner_id, series_id, title, schedule, anchor, builtin, amount, effective_from) values
  (pg_temp.u(713), pg_temp.u(101), pg_temp.u(13), pg_temp.u(713), 'Fajr', 'daily', 'any_time', 'fajr', 1, '2026-12-01');

insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select pg_temp.u(101), pg_temp.u(t), pg_temp.u(o), '2026-12-23', done, at, gen_random_uuid() from (values
    (301, 1, true, '2026-12-23 08:00+00'::timestamptz), (401, 1, false, '2026-12-23 08:10+00'),
    (302, 2, true, '2026-12-23 05:00+00'), (402, 2, true, '2026-12-23 09:00+00'),       -- all done at 10:00am in Lagos
    (303, 3, true, '2026-12-23 12:00+00'), (403, 3, true, '2026-12-23 14:30+00'),       -- all done at 9:30am in Toronto
    (304, 4, true, '2026-12-23 08:00+00'), (305, 5, true, '2026-12-23 08:00+00'),
    (306, 6, true, '2026-12-23 08:00+00'), (406, 6, true, '2026-12-23 11:00+00'),       -- the marked one is set aside
    (307, 7, true, '2026-12-23 08:00+00'), (310, 10, true, '2026-12-23 12:15+00'),
    (311, 11, true, '2026-12-23 08:00+00'), (313, 13, true, '2026-12-23 08:00+00'), (713, 13, true, '2026-12-23 08:00+00')) v(t, o, done, at);
insert into public.leave_days (space_id, user_id, day) values (pg_temp.u(101), pg_temp.u(4), '2026-12-23');
insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.u(101), pg_temp.u(5), '2026-12-20', '2026-12-30');
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u(6), '2026-12-22', '2026-12-28');
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, series_ids, reason, status, effective_from) values
  (pg_temp.u(101), pg_temp.u(10), '2026-12-22', '2026-12-28', false, array[pg_temp.u(410)], 'A made-up reason that is long enough.', 'approved', '2026-12-22');
insert into private.rules_first (space_id, user_id, since, first_day) values (pg_temp.u(101), pg_temp.u(11), '2026-12-01', null);

insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
  select pg_temp.u(101), pg_temp.u(o), day::date, status::public.day_status, 2, 2, pct from (values
    (1, '2026-12-19', 'met', 80), (1, '2026-12-20', 'missed', 50), (1, '2026-12-21', 'met', 85), (1, '2026-12-22', 'perfect', 100),
    (2, '2026-12-20', 'missed', 40), (2, '2026-12-21', 'missed', 20), (2, '2026-12-22', 'missed', 0),
    (3, '2026-12-20', 'met', 90), (3, '2026-12-21', 'met', 90), (3, '2026-12-22', 'pardoned', 10),
    (4, '2026-12-21', 'leave', 0), (4, '2026-12-22', 'free', 0), (5, '2026-12-22', 'paused', 0),
    (7, '2026-12-22', 'missed', 30), (13, '2026-11-30', 'missed', 30)) v(o, day, status, pct);
insert into public.member_stats (space_id, user_id, streak, best_streak, carried_streak, carried_at) values
  (pg_temp.u(101), pg_temp.u(1), 2, 9, null, null), (pg_temp.u(101), pg_temp.u(2), 0, 4, null, null),
  (pg_temp.u(101), pg_temp.u(3), 32, 32, 30, '2026-12-19'), (pg_temp.u(101), pg_temp.u(7), 0, 1, null, null)
  on conflict (space_id, user_id) do update set streak = excluded.streak, carried_streak = excluded.carried_streak, carried_at = excluded.carried_at;
-- Bilal owes a note that's overdue. Aisha's is due tomorrow. Dawud sent theirs. Nana's was for a day that was undone. Omar is late with the fee only.
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, status, submitted_at, min_seconds, amount_kobo) values
  (pg_temp.u(101), pg_temp.u(2), pg_temp.u(2), '2026-12-22', 'reflection_note', '2026-12-23 08:00+00', 'open', null, 300, null),
  (pg_temp.u(101), pg_temp.u(7), pg_temp.u(7), '2026-12-22', 'reflection_note', '2026-12-23 08:00+00', 'open', null, 300, null),
  (pg_temp.u(101), pg_temp.u(1), pg_temp.u(1), '2026-12-22', 'donation', '2026-12-24 08:00+00', 'open', null, null, 100000),
  (pg_temp.u(101), pg_temp.u(4), pg_temp.u(4), '2026-12-20', 'reflection_note', '2026-12-21 08:00+00', 'submitted', '2026-12-21 07:00+00', 300, null),
  (pg_temp.u(101), pg_temp.u(14), pg_temp.u(14), '2026-12-20', 'reflection_note', '2026-12-21 08:00+00', 'open', null, 300, null);
insert into public.missed_day_undos (space_id, user_id, day) values (pg_temp.u(101), pg_temp.u(14), '2026-12-20');
insert into public.subscriptions (space_id, user_id, plan_id, status, grace_ends_at) values (pg_temp.u(101), pg_temp.u(15), pg_temp.u(900), 'past_due', '2026-12-20 08:00+00')
  on conflict do nothing;
set local session_replication_role = origin;
select set_config('wmt.test_now', '2026-12-23 17:00+00', true);

create function pg_temp.act(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create temp table got (what text primary key, board jsonb);
grant all on got to authenticated;
select pg_temp.act(pg_temp.u(1));
insert into got values
  ('day', public.leaderboard(pg_temp.u(101))), ('two', public.leaderboard(pg_temp.u(101), p_limit => 2)),
  ('yesterday', public.leaderboard(pg_temp.u(101), p_day => '2026-12-22')), ('future', public.leaderboard(pg_temp.u(101), p_day => '2027-05-01')),
  ('week', public.leaderboard(pg_temp.u(101), 'today', 'week')), ('month', public.leaderboard(pg_temp.u(101), 'today', 'month')),
  ('streak', public.leaderboard(pg_temp.u(101), 'streak')), ('streak then', public.leaderboard(pg_temp.u(101), 'streak', 'day', '2026-12-21')),
  ('streak before', public.leaderboard(pg_temp.u(101), 'streak', 'day', '2026-12-10')),
  ('missed', public.leaderboard(pg_temp.u(101), 'misses', 'day', '2026-12-22')), ('missed week', public.leaderboard(pg_temp.u(101), 'misses', 'week')),
  ('late', public.leaderboard(pg_temp.u(101), 'defaulters'));
reset role;
create function pg_temp.of(p_what text, p_name text) returns jsonb language sql as $$
  select r from got, jsonb_array_elements(board -> 'rows') r where what = p_what and coalesce(r ->> 'name', 'A member') = p_name $$;

-- The one rule for which actions count, for one person and for all.
select results_eq(
  $$ select g.user_id, g.pct from private.group_day(pg_temp.u(101), '2026-12-23') g where g.pct is not null order by 1 $$,
  $$ select m.user_id, (select floor(count(*) filter (where d.done) * 100.0 / nullif(count(*), 0))::int from private.tasks_on(m.space_id, m.user_id, '2026-12-23') t
                         left join public.task_days d on d.task_id = t.id and d.day = '2026-12-23')
       from public.memberships m where m.space_id = pg_temp.u(101) and m.status = 'active' and m.user_id not in (pg_temp.u(4), pg_temp.u(5), pg_temp.u(11), pg_temp.u(12)) order by 1 $$,
  'BOARD-1: today''s percentages are the ones private.tasks_on gives, member by member');

select is(pg_temp.of('day', 'Aisha'), '{"place":6,"name":"Aisha","value":50,"me":true}', 'BOARD-2: half done is 50% (a longer streak comes first), and an ended action, a dropped goal, last month and a weekend action don''t count');
select is(pg_temp.of('day', 'Cala'), '{"place":1,"name":"Cala","value":100,"finished":"09:30"}', 'BOARD-3: finishing at 9:30am in Toronto comes before 10am in Lagos, each on their own clock');
select is(pg_temp.of('day', 'Bilal'), '{"place":2,"name":"Bilal","value":100,"finished":"10:00"}', 'BOARD-4: and Bilal is second');
select is(pg_temp.of('day', 'Farida'), '{"place":3,"name":"Farida","value":100,"finished":"12:00"}', 'BOARD-5: on excused days, the marked action doesn''t count, and the line reads like any other');
select is(pg_temp.of('day', 'Jamal'), '{"place":4,"name":"Jamal","value":100,"finished":"13:15"}', 'BOARD-6: nor does one action on a pause');
select is(pg_temp.of('day', 'Musa') -> 'value', '66', 'BOARD-7: a built-in prayer counts');
select is(pg_temp.of('day', 'Dawud'), '{"name":"Dawud"}', 'BOARD-8: on leave: named, with no number and no reason');
select is(pg_temp.of('day', 'Esther'), '{"name":"Esther"}', 'BOARD-9: on a pause: the same');
select is(pg_temp.of('day', 'Kabir'), '{"name":"Kabir"}', 'BOARD-10: before their first day counts: the same');
select is(pg_temp.of('day', 'Latif'), '{"name":"Latif"}', 'BOARD-11: with no actions: the same');
select is(pg_temp.of('day', 'A member'), '{"value":50,"place":7}', 'BOARD-12: a hidden name isn''t sent, and nothing says whose line it is');
select is((select board ->> 'total' from got where what = 'day'), '13', 'BOARD-13: everyone active in this group, nobody who left, nobody from another group');
select ok((select board::text !~ '71000000|@|Gone|Other' from got where what = 'day'), 'BOARD-14: no ids, no emails');
select is((select board -> 'me' from got where what = 'two'), pg_temp.of('day', 'Aisha'), 'BOARD-15: my own line comes with a short list too');
select is((select jsonb_array_length(board -> 'rows') from got where what = 'two'), 2, 'BOARD-16: and the list is as short as asked');
select is((select board ->> 'day' from got where what = 'future'), '2026-12-23', 'BOARD-17: a day that hasn''t come is today');

select is(pg_temp.of('yesterday', 'Aisha'), '{"place":1,"name":"Aisha","value":100,"me":true}', 'BOARD-18: a closed day reads as it closed');
select is(pg_temp.of('yesterday', 'Cala'), '{"name":"Cala"}', 'BOARD-19: a pardoned or undone day has no number');
select is(pg_temp.of('yesterday', 'Bilal') -> 'place', null, 'BOARD-20: 0% has no place, so no medal');
select is(pg_temp.of('week', 'Aisha') -> 'value', '78', 'BOARD-21: the week is the average of its closed days');
select is(pg_temp.of('week', 'Cala') -> 'value', '90', 'BOARD-22: without the ones that don''t count');
select is(pg_temp.of('week', 'Dawud'), '{"name":"Dawud"}', 'BOARD-23: leave and free days give no average');
select is((select (board ->> 'from') || ' ' || (board ->> 'to') from got where what = 'week'), '2026-12-17 2026-12-23', 'BOARD-24: a week is the 7 days up to the date');
select is((select (board ->> 'from') || ' ' || (board ->> 'to') from got where what = 'month'), '2026-12-01 2026-12-31', 'BOARD-25: a month is the date''s own');
select is(pg_temp.of('month', 'Musa'), '{"name":"Musa"}', 'BOARD-26: November isn''t in December');

select is(pg_temp.of('streak', 'Cala'), '{"place":1,"name":"Cala","value":32}', 'BOARD-27: streaks as members see their own');
select is(pg_temp.of('streak', 'Aisha') -> 'value', '2', 'BOARD-28: and mine');
select is(pg_temp.of('streak then', 'Aisha') -> 'value', '1', 'BOARD-29: on an earlier date, the streak of that evening');
select is(pg_temp.of('streak then', 'Cala') -> 'value', '32', 'BOARD-30: with what was carried from the old app');
select is(pg_temp.of('streak before', 'Cala'), '{"name":"Cala"}', 'BOARD-31: and nothing made up from before it was carried');

select is((select jsonb_agg(coalesce(r ->> 'name', 'A member') order by r ->> 'name') from got, jsonb_array_elements(board -> 'rows') r where what = 'missed'), '["Bilal", "A member"]', 'BOARD-32: only who missed that day');
select is(pg_temp.of('missed week', 'Bilal') -> 'value', '3', 'BOARD-33: and how many days in the period');
select is(pg_temp.of('late', 'Bilal'), '{"name":"Bilal"}', 'BOARD-34: something overdue: the name and nothing else');
select is((select board ->> 'total' from got where what = 'late'), '2', 'BOARD-35: not what is due later, sent, or for an undone day, and never a late fee');

select pg_temp.act(pg_temp.u(8));
select throws_ok($$ select public.leaderboard(pg_temp.u(101)) $$, '42501', 'not_allowed', 'BOARD-36: another group''s member can''t read it');
reset role;
select pg_temp.act(pg_temp.u(9));
select throws_ok($$ select public.leaderboard(pg_temp.u(101)) $$, '42501', 'not_allowed', 'BOARD-37: nor someone who left');
reset role;
select ok(not has_function_privilege('anon', 'public.leaderboard(uuid,text,text,date,integer)', 'execute')
      and not has_function_privilege('authenticated', 'private.group_day(uuid,date)', 'execute'), 'BOARD-38: nobody signed out, and nobody the inner function');
select pg_temp.act(pg_temp.u(1));
select throws_ok($$ select public.leaderboard(pg_temp.u(101), 'excused') $$, '22023', 'invalid_view', 'BOARD-39: only the four lists');
reset role;
select * from finish();
rollback;
