-- 20270222850000 LEADERBOARD (the changed design, 24 Dec): today names nobody; closed days in bands by name; nobody with no result
-- and nobody on a full pause is returned. Made-up people.
-- Now is Wed 23 Dec 2026, 5pm UTC: 6pm in Lagos, noon in Toronto.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(32);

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
    (7, '2026-12-22', 'missed', 30), (13, '2026-11-30', 'missed', 30),
    (5, '2026-12-19', 'met', 90)) v(o, day, status, pct);   -- Esther, before her pause
insert into public.member_stats (space_id, user_id, streak, best_streak, carried_streak, carried_at) values
  (pg_temp.u(101), pg_temp.u(1), 2, 9, null, null), (pg_temp.u(101), pg_temp.u(2), 0, 4, null, null),
  (pg_temp.u(101), pg_temp.u(3), 32, 32, 30, '2026-12-19'), (pg_temp.u(101), pg_temp.u(7), 0, 1, null, null),
  (pg_temp.u(101), pg_temp.u(5), 3, 3, null, null)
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

-- 1. Today names nobody.
select is((select board - 'today' - 'day' - 'from' - 'to' from got where what = 'day'),
  '{"open": true, "standard": 80, "counted": 9, "finished": 4, "started": 7, "dots": null, "total": 0, "rows": [],
    "me": {"value": 50, "place": 6, "next": 100, "passes": 2}}'::jsonb,
  'BOARD-2: today, the whole answer: how many are counted, finished and started, my 50% in 6th place, and one more tick passes two. No names, no list');
select ok((select board::text !~ 'name|71000000|@|Aisha|Cala|Bilal|finished_at|First' from got where what = 'day'), 'BOARD-3: today has no name, id or email in it at all');
select is((select board -> 'dots' from got where what = 'day'), 'null'::jsonb, 'BOARD-4: under 20 people, no dots');
select is((select board -> 'me' from got where what = 'two'), (select board -> 'me' from got where what = 'day'), 'BOARD-5: a short list asks nothing different today');
select is((select board ->> 'day' from got where what = 'future'), '2026-12-23', 'BOARD-6: a day that hasn''t come is today');

-- 2. Closed days: names, in steps of 10% rounded down, in bands by name; no finish times, no places.
select is((select board -> 'rows' from got where what = 'yesterday'),
  '[{"name": "Aisha", "value": 100, "me": true}, {"value": 30}, {"name": "Bilal", "value": 0}]'::jsonb,
  'BOARD-7: yesterday as it closed: a hidden name has no name, a pardoned or free day isn''t on it, and nobody has a place or a time');
select is((select board -> 'rows' from got where what = 'week'),
  '[{"name": "Cala", "value": 90}, {"name": "Aisha", "value": 70, "me": true}, {"value": 30}, {"name": "Bilal", "value": 20}]'::jsonb,
  'BOARD-8: the week, closed days only, in steps of 10% rounded down (Aisha''s 78.75 is 70)');
select is((select (board ->> 'from') || ' ' || (board ->> 'to') from got where what = 'week'), '2026-12-17 2026-12-22', 'BOARD-9: a week is the 7 days up to the date, and today isn''t closed');
select is((select (board ->> 'from') || ' ' || (board ->> 'to') from got where what = 'month'), '2026-12-01 2026-12-22', 'BOARD-10: a month is the date''s own, up to yesterday');
select is((select board -> 'rows' from got where what = 'month'), (select board -> 'rows' from got where what = 'week'), 'BOARD-11: November isn''t in December');
select ok((select bool_and(r ->> 'value' in ('0','10','20','30','40','50','60','70','80','90','100')) from got, jsonb_array_elements(board -> 'rows') r where what in ('yesterday', 'week', 'month')),
  'BOARD-12: every closed-day number is a 10');
select is(array[private.board_step(79), private.board_step(80), private.board_step(89.9), private.board_step(95), private.board_step(100), private.board_step(0)],
  array[70, 80, 80, 90, 100, 0], 'BOARD-30: steps of 10% round down: 79 is 70, 80 is 80, 95 is 90, and only 100 is 100');
-- Bands sorted by name: two people level in one band.
select is((select board -> 'rows' -> 0 from got where what = 'yesterday'), '{"name": "Aisha", "value": 100, "me": true}', 'BOARD-13: my own line is mine');

-- 3. Nobody with no result, and nobody on a full pause, on any list.
select ok((select bool_and(board::text !~ 'Dawud|Kabir|Latif|Musa|Esther') from got where what in ('yesterday', 'week', 'month')),
  'BOARD-14: leave, before the first day, no actions, no result in the period: not returned; Esther is on a pause today and her day before it isn''t shown');
select is((select board -> 'rows' from got where what = 'streak'),
  '[{"place": 1, "name": "Cala", "value": 32}, {"place": 2, "name": "Aisha", "value": 2, "me": true}]'::jsonb,
  'BOARD-15: streaks: only who has one, and not Esther''s 3 on her pause');
select is((select board -> 'rows' -> 1 ->> 'value' from got where what = 'streak then'), '1', 'BOARD-16: on an earlier date, the streak of that evening');
select is((select board -> 'rows' -> 0 from got where what = 'streak then'), '{"place": 1, "name": "Cala", "value": 32}', 'BOARD-17: with what was carried from the old app');
select is((select board -> 'rows' from got where what = 'streak before'), '[]'::jsonb, 'BOARD-18: and nothing made up from before it was carried');
select is((select board -> 'rows' from got where what = 'missed'), '[{"place": 1, "name": "Bilal", "value": 1}, {"place": 1, "value": 1}]'::jsonb, 'BOARD-19: only who missed that day');
select is((select board -> 'rows' -> 0 from got where what = 'missed week'), '{"place": 1, "name": "Bilal", "value": 3}', 'BOARD-20: and how many days in the period');
select is((select board -> 'rows' from got where what = 'late'), '[{"name": "Bilal"}, {}]'::jsonb, 'BOARD-21: something overdue: the name and nothing else');
select is((select board ->> 'total' from got where what = 'late'), '2', 'BOARD-22: not what is due later, sent, or for an undone day, and never a late fee');
select ok((select bool_and(board::text !~ '71000000|@|Gone|Other|finished_at|"at"|\d\d:\d\d') from got), 'BOARD-23: no ids, no emails, nobody who left or from another group, and no finish time anywhere');

select pg_temp.act(pg_temp.u(8));
select throws_ok($$ select public.leaderboard(pg_temp.u(101)) $$, '42501', 'not_allowed', 'BOARD-24: another group''s member can''t read it');
reset role;
select pg_temp.act(pg_temp.u(9));
select throws_ok($$ select public.leaderboard(pg_temp.u(101)) $$, '42501', 'not_allowed', 'BOARD-25: nor someone who left');
reset role;
select ok(not has_function_privilege('anon', 'public.leaderboard(uuid,text,text,date,integer)', 'execute')
      and not has_function_privilege('authenticated', 'private.group_day(uuid,date)', 'execute'), 'BOARD-26: nobody signed out, and nobody the inner function');
select pg_temp.act(pg_temp.u(1));
select throws_ok($$ select public.leaderboard(pg_temp.u(101), 'excused') $$, '22023', 'invalid_view', 'BOARD-27: only the four lists');
reset role;

-- From 20 people, today has dots: numbers only, as many as are counted, and still no names.
set local session_replication_role = replica;
insert into auth.users (id, email) select pg_temp.u(n), 'board-' || n || '@example.test' from generate_series(20, 31) n;
insert into public.profiles (id, first_name, gender, time_zone) select pg_temp.u(n), 'Extra ' || n, 'brother', 'Africa/Lagos' from generate_series(20, 31) n
  on conflict (id) do update set first_name = excluded.first_name, time_zone = excluded.time_zone;
insert into public.memberships (space_id, user_id, status, created_at) select pg_temp.u(101), pg_temp.u(n), 'active', '2026-11-01' from generate_series(20, 31) n on conflict do nothing;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
  select pg_temp.u(200 + n), pg_temp.u(101), pg_temp.u(n), '2026-12-01', 'health', 'Goal ' || n, 30, 'days' from generate_series(20, 31) n;
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, anchor, amount, effective_from)
  select pg_temp.u(300 + n), pg_temp.u(101), pg_temp.u(n), pg_temp.u(200 + n), pg_temp.u(300 + n), 'Action', 'daily', 'any_time', 1, '2026-12-01' from generate_series(20, 31) n;
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(1));
insert into got values ('twenty', public.leaderboard(pg_temp.u(101)));
reset role;
select is((select jsonb_array_length(board -> 'dots') from got where what = 'twenty'), 21, 'BOARD-28: from 20 counted, a dot for each, and the 12 new ones at 0%');
select ok((select board::text !~ 'name|Extra|71000000' from got where what = 'twenty'), 'BOARD-29: the dots are numbers only');
-- OWNER-ONLY (800000): an admin and the owner read here exactly what a member reads. The rest of what they may read (money,
-- emails, numbers, free days) is the owner's or nobody's, and none of it comes through this list.
set local session_replication_role = replica;
update public.memberships set role = 'admin' where space_id = pg_temp.u(101) and user_id = pg_temp.u(2);
update public.memberships set role = 'owner' where space_id = pg_temp.u(101) and user_id = pg_temp.u(3);
set local session_replication_role = origin;
select pg_temp.act(pg_temp.u(14));
insert into got values ('m day', public.leaderboard(pg_temp.u(101))), ('m month', public.leaderboard(pg_temp.u(101), 'today', 'month')),
  ('m late', public.leaderboard(pg_temp.u(101), 'defaulters')), ('m streak', public.leaderboard(pg_temp.u(101), 'streak'));
reset role;
select pg_temp.act(pg_temp.u(2));
insert into got values ('a day', public.leaderboard(pg_temp.u(101))), ('a month', public.leaderboard(pg_temp.u(101), 'today', 'month')),
  ('a late', public.leaderboard(pg_temp.u(101), 'defaulters')), ('a streak', public.leaderboard(pg_temp.u(101), 'streak'));
reset role;
select pg_temp.act(pg_temp.u(3));
insert into got values ('o day', public.leaderboard(pg_temp.u(101))), ('o month', public.leaderboard(pg_temp.u(101), 'today', 'month')),
  ('o late', public.leaderboard(pg_temp.u(101), 'defaulters')), ('o streak', public.leaderboard(pg_temp.u(101), 'streak'));
reset role;
-- Everything but the reader's own line.
create function pg_temp.plain(b jsonb) returns jsonb language sql as $$
  select (b - 'me') || jsonb_build_object('rows', coalesce((select jsonb_agg(r - 'me' order by n)
                                                             from jsonb_array_elements(b -> 'rows') with ordinality x(r, n)), '[]'::jsonb)) $$;
select ok((select count(distinct (split_part(what, ' ', 2), pg_temp.plain(board))) = 4
             and bool_and(board::text !~* '@|kobo|amount|whatsapp|phone|email|grace|period|paid|free_day|71000000')
             from got where what ~ '^[mao] '),
  'BOARD-31: an admin and the owner read the same lists as a member, with no money, contact details or ids (800000)');

-- KEEP-TICK (760000): an action changed that same morning has today's copy and one from tomorrow. Today it counts once, with
-- its tick, and tomorrow's copy not at all.
insert into got select 'before', to_jsonb(g) from private.group_day(pg_temp.u(101), '2026-12-23') g where g.user_id = pg_temp.u(1);
set local session_replication_role = replica;
update public.tasks set effective_to = '2026-12-23' where id = pg_temp.u(401);
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, anchor, amount, effective_from) values
  (pg_temp.u(801), pg_temp.u(101), pg_temp.u(1), pg_temp.u(201), pg_temp.u(401), 'Action 400, changed', 'daily', 'any_time', 2, '2026-12-24');
set local session_replication_role = origin;
select is((select to_jsonb(g) from private.group_day(pg_temp.u(101), '2026-12-23') g where g.user_id = pg_temp.u(1)),
  (select board from got where what = 'before'),
  'BOARD-32: a same-morning change (760000) still counts once today, and its tick stays');
select * from finish();
rollback;
