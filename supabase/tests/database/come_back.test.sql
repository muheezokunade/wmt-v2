-- COME-BACK (20270223016000): three good days after a miss bring the old streak back. Made-up people only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(42);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('c0be0000-0000-4000-8000-0000000000' || p)::uuid $$;
insert into auth.users (id, email) select pg_temp.u(lpad(x::text, 2, '0')), 'come-back-' || x || '@example.test' from generate_series(1, 40) x;
insert into public.spaces (id, slug, name) values (pg_temp.u('aa'), 'come-back-test', 'Come back');
insert into public.space_settings (space_id) values (pg_temp.u('aa'));
insert into public.memberships (space_id, user_id, role) select pg_temp.u('aa'), pg_temp.u(lpad(x::text, 2, '0')), 'member' from generate_series(1, 40) x;

-- A member's days from a start day, one letter a day: G met, P perfect, M missed, Z paused, L leave, F free, N no actions,
-- D pardoned, '.' no day.
create function pg_temp.days(p text, p_from date, p_days text) returns void language sql as $$
  insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
  select pg_temp.u('aa'), pg_temp.u(p), p_from + (i - 1),
         (case substr(p_days, i, 1) when 'G' then 'met' when 'P' then 'perfect' when 'M' then 'missed' when 'Z' then 'paused'
            when 'L' then 'leave' when 'F' then 'free' when 'N' then 'no_tasks' else 'pardoned' end)::public.day_status,
         8, case when substr(p_days, i, 1) in ('G', 'P') then 8 else 0 end, case when substr(p_days, i, 1) in ('G', 'P') then 100 else 0 end, false, false
    from generate_series(1, length(p_days)) i where substr(p_days, i, 1) <> '.' $$;
create function pg_temp.streak(p text) returns integer language sql as $$
  select private.refresh_streak(pg_temp.u('aa'), pg_temp.u(p)) is null;
  select streak from public.member_stats where space_id = pg_temp.u('aa') and user_id = pg_temp.u(p) $$;
create function pg_temp.card(p text, p_today date) returns jsonb language sql as $$ select private.come_back(pg_temp.u('aa'), pg_temp.u(p), p_today) $$;
-- The streak as refresh_streak counted it before this update, for comparing.
create function pg_temp.old_streak(p text) returns integer language sql as $$
  select count(*) filter (where status in ('met', 'perfect') and day > coalesce((select max(day) from public.day_results
           where space_id = pg_temp.u('aa') and user_id = pg_temp.u(p) and status = 'missed'), '-infinity'))::integer
    from public.day_results where space_id = pg_temp.u('aa') and user_id = pg_temp.u(p) $$;

-- 1. Asleep until its date: every streak is what it was ------------------------------------------------------------------
select is((select (starts_at at time zone 'UTC')::date from private.rule_dates where rule = 'come_back'), date '2999-01-01', 'it comes in asleep: its date is far ahead');
-- 20 made-up histories (members 21 to 40), from a fixed pseudo-random pattern of 90 days each.
do $$ begin
  for i in 21..40 loop
    perform pg_temp.days(lpad(i::text, 2, '0'), date '2027-01-01',
      (select string_agg(substr('GGGGGGPPMZLNDG', 1 + ((i * 7919 + d * 104729) % 14), 1), '' order by d) from generate_series(1, 90) d));
  end loop;
end $$;
select is((select count(*) filter (where pg_temp.streak(lpad(i::text, 2, '0')) <> pg_temp.old_streak(lpad(i::text, 2, '0'))) from generate_series(21, 40) i), 0::bigint,
  'asleep, 20 made-up histories of 90 days: every streak is exactly the old count');

update private.rule_dates set starts_at = timestamptz '2027-01-01 00:00+01' where rule = 'come_back';

-- 2. The way back -----------------------------------------------------------------------------------------------------------
-- 01: 12 good days, a miss on the 13th, then 3 good days: 15.
select pg_temp.days('01', date '2027-01-01', 'GGGGGGGGGGGGM');
select is(pg_temp.streak('01'), 0, 'the night of the miss: 0, as today');
select is(pg_temp.card('01', date '2027-01-14'), '{"state": "waiting", "missed": "2027-01-13", "waiting": 12, "kept": 0, "kept_days": [], "yesterday": true, "start": null}'::jsonb, 'the next morning: the 12-day streak is waiting, 0 of 3 kept');
select pg_temp.days('01', date '2027-01-14', 'GG');
select is(pg_temp.streak('01'), 2, 'two good days: the streak shows 2 until the third');
select is(pg_temp.card('01', date '2027-01-16') ->> 'kept', '2', 'and the card says 2 of 3');
select is(pg_temp.card('01', date '2027-01-16') ->> 'yesterday', 'false', 'not "yesterday was missed" any more');
select is(pg_temp.card('01', date '2027-01-16') -> 'kept_days', '["2027-01-14", "2027-01-15"]'::jsonb, 'with the two days kept, for the row of three');
select pg_temp.days('01', date '2027-01-16', 'G');
select is(pg_temp.streak('01'), 15, 'the third good day: 12 + 3 = 15');
select is((select streak_from from public.member_stats where user_id = pg_temp.u('01')), date '2027-01-01', 'the run still starts on the 1st');
select is((select best_streak from public.member_stats where user_id = pg_temp.u('01')), 15, 'best 15');
select is(pg_temp.card('01', date '2027-01-17'), '{"state": "back", "missed": "2027-01-13", "streak": 15}'::jsonb, 'the next morning: "Your streak is back: 15 days"');
select is((select status from public.day_results where user_id = pg_temp.u('01') and day = '2027-01-13'), 'missed'::public.day_status, 'the missed day stays missed');
select pg_temp.days('01', date '2027-01-17', 'GG');
select is(pg_temp.streak('01'), 17, 'and it goes on: 17');
select is(pg_temp.card('01', date '2027-01-19'), null, 'and once another day has closed, no card');
-- The year's longest run (wrapped) goes over the missed day too, as the streak does; 02's, with no way back, doesn't.
create function pg_temp.best_in_2027(p text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v := public.wrapped(pg_temp.u('aa'), 2027) ->> 'best_streak';
  execute 'reset role';
  return v;
end $$;
select is(pg_temp.best_in_2027('01'), '17', 'wrapped''s longest run in 2027: 17, through the missed day');

-- 02: a miss during the 3 days ends the old streak.
select pg_temp.days('02', date '2027-01-01', 'GGGGGGGGGG');
do $$ begin perform pg_temp.streak('02'); end $$;
select pg_temp.days('02', date '2027-01-11', 'M' || 'GM');
select is(pg_temp.streak('02'), 0, 'a miss on the second of the 3 days: 0');
select is(pg_temp.card('02', date '2027-01-14'), jsonb_build_object('state', 'ended', 'missed', '2027-01-13', 'ended', 10, 'best', 10), '"A new streak starts today": the 10-day one has ended, the longest is still 10');
select pg_temp.days('02', date '2027-01-14', 'GGGG');
select is(pg_temp.streak('02'), 4, 'and the new one counts from there: 4, with nothing brought back');
select is(pg_temp.best_in_2027('02'), '10', 'and wrapped''s longest run stays the 10 before the miss');

-- 03: days that don't count wait.
select pg_temp.days('03', date '2027-01-01', 'GGGGGM' || 'GZZLGNFDG');
select is(pg_temp.streak('03'), 8, 'pause, leave, no actions, free and pardoned days in the 3: they wait, and 5 + 3 = 8');

-- 04: once a calendar month. A second miss in January: the card helps, without the offer.
select pg_temp.days('04', date '2027-01-01', 'GGGGGM' || 'GGG' || 'GGGGM');
select is(pg_temp.streak('04'), 0, 'a second miss in January: 0');
select is(pg_temp.card('04', date '2027-01-15') ->> 'state', 'missed', 'its card: "Yesterday was missed", with no offer');
select pg_temp.days('04', date '2027-01-15', 'GGG');
select is(pg_temp.streak('04'), 3, 'and 3 good days make 3, not more');

-- 05: an old streak of 1 or 2 isn't offered, and the month's chance is kept.
select pg_temp.days('05', date '2027-01-01', 'GGM' || 'GGGGM' || 'GGG');
select is(pg_temp.streak('05'), 7, 'an old 2: no offer; the next miss in January, after 4, is the one brought back: 4 + 3 = 7');

-- 06: the month is the missed day's. A miss on 31 January is January's; its days run into February.
select pg_temp.days('06', date '2027-01-20', 'GGGGGGGGGGGM' || 'GGG' || 'GGGM' || 'GGG');
-- 11 good, a miss on 31 January, 3 good: 14; 3 more: 17; a miss on 7 February is February's own chance: 17 + 3 = 20.
select is(pg_temp.streak('06'), 20, 'a miss on the last day of January, its 3 days in February: January''s chance; February''s own is still there: 20');

-- 07: before the rule's date, a miss isn't brought back.
select pg_temp.days('07', date '2026-12-15', 'GGGGGGGGGGM' || 'GGG');
select is(pg_temp.streak('07'), 3, 'a miss on 25 December, before the date: 3');

-- 08: an undo, a pardon or "I slept off" changes the missed day: it settles as today, and the month's chance is still there.
select pg_temp.days('08', date '2027-01-01', 'GGGGGM' || 'GG' || 'GGGM' || 'GGG');
update public.day_results set status = 'pardoned' where user_id = pg_temp.u('08') and day = '2027-01-06';
select is(pg_temp.streak('08'), 13, 'the first miss pardoned: it never was one, so the later miss is January''s: 10 + 3 = 13');

-- 09: a carried streak from the old app comes back too.
insert into public.member_stats (space_id, user_id, carried_streak, carried_at) values (pg_temp.u('aa'), pg_temp.u('09'), 40, date '2026-12-31');
select pg_temp.days('09', date '2027-01-01', 'GGGM' || 'GGG');
select is(pg_temp.streak('09'), 46, 'a carried 40, 3 more, a miss, 3 good: 46');

-- 3. Milestones once per run ---------------------------------------------------------------------------------------------
-- 10: a streak of 10 (7 paid), a miss, back as 13: 7 isn't paid again.
select pg_temp.days('10', date '2027-01-01', 'GGGGGGG');
do $$ begin perform pg_temp.streak('10'); end $$;
select pg_temp.days('10', date '2027-01-08', 'GGGM' || 'G');
do $$ begin perform pg_temp.streak('10'); end $$;
select pg_temp.days('10', date '2027-01-13', 'GG');
select is(pg_temp.streak('10'), 13, 'back as 13');
select is((select count(*) from public.xp_ledger where user_id = pg_temp.u('10') and reason = 'streak_7'), 1::bigint, 'streak_7 paid once in the run, not again when it came back');
-- 11: 28, a miss, back as 31: 30 is paid then, once.
select pg_temp.days('11', date '2027-01-01', repeat('G', 28));
do $$ begin perform pg_temp.streak('11'); end $$;
select pg_temp.days('11', date '2027-01-29', 'M');
do $$ begin perform pg_temp.streak('11'); end $$;
select pg_temp.days('11', date '2027-01-30', 'G'); do $$ begin perform pg_temp.streak('11'); end $$;
select pg_temp.days('11', date '2027-01-31', 'G'); do $$ begin perform pg_temp.streak('11'); end $$;
select pg_temp.days('11', date '2027-02-01', 'G');
select is(pg_temp.streak('11'), 31, 'back as 31');
select is((select count(*) from public.xp_ledger where user_id = pg_temp.u('11') and reason = 'streak_30'), 1::bigint, 'streak_30 paid the night it came back, once');
select is((select day from public.xp_ledger where user_id = pg_temp.u('11') and reason = 'streak_30'), date '2027-02-01', 'dated the third good day');
select is((select count(*) from public.xp_ledger where user_id = pg_temp.u('11') and reason = 'streak_7'), 1::bigint, 'and 7 once');
-- A refresh after (a close again) pays nothing more.
do $$ begin perform pg_temp.streak('11'); end $$;
select is((select count(*) from public.xp_ledger where user_id = pg_temp.u('11')), 2::bigint, 'refreshing again pays nothing more');

-- 4. "Start with one": one of their own open actions, never a prayer, never one set aside, with its goal's reason --------
update public.space_settings set salah_built_in = true where space_id = pg_temp.u('aa');
select ok((select count(*) from private.tasks_on(pg_temp.u('aa'), pg_temp.u('12'), date '2027-01-06') where builtin is not null) = 5, 'the five prayers are on 12''s Today');
insert into public.goals (id, space_id, owner_id, month, pillar, title, why, target_value, target_unit, position) values
  (pg_temp.u('b1'), pg_temp.u('aa'), pg_temp.u('12'), '2027-01-01', 'health', 'Move more', 'For my health', 30, 'days', 0),
  (pg_temp.u('b2'), pg_temp.u('aa'), pg_temp.u('12'), '2027-01-01', 'learning', 'Read', null, 30, 'days', 1);
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, must, effective_from, amount) values
  (pg_temp.u('d1'), pg_temp.u('aa'), pg_temp.u('12'), pg_temp.u('b1'), pg_temp.u('e1'), 'Walk 20 minutes', true, '2027-01-01', 1),
  (pg_temp.u('d2'), pg_temp.u('aa'), pg_temp.u('12'), pg_temp.u('b2'), pg_temp.u('e2'), 'Read 2 pages', false, '2027-01-01', 1);
select pg_temp.days('12', date '2027-01-01', 'GGGGM');
select is(pg_temp.card('12', date '2027-01-06') -> 'start', jsonb_build_object('id', pg_temp.u('d1'), 'title', 'Walk 20 minutes', 'why', 'For my health'),
  'the day after: their own MUST first, with its goal''s reason; never Fajr');
do $$ begin perform set_config('wmt.test_now', '2027-01-06 11:00+00', true); end $$;
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id) values (pg_temp.u('aa'), pg_temp.u('d1'), pg_temp.u('12'), '2027-01-06', true, now(), gen_random_uuid());
select is(pg_temp.card('12', date '2027-01-06') -> 'start', jsonb_build_object('id', pg_temp.u('d2'), 'title', 'Read 2 pages', 'why', null),
  'once that''s ticked, the next; no reason written, no reason');
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, task_ids, series_ids, reason, status, effective_from, decided_at)
values (pg_temp.u('aa'), pg_temp.u('12'), '2027-01-06', '2027-01-08', false, array[pg_temp.u('d2')], array[pg_temp.u('e2')], 'A made-up reason that is long enough', 'approved', '2027-01-06', now());
select is(pg_temp.card('12', date '2027-01-06') -> 'start', 'null'::jsonb, 'an action set aside by a pause is never offered');

-- 5. Only the member reads it ---------------------------------------------------------------------------------------------
select is((select has_function_privilege('authenticated', 'private.come_back(uuid,uuid,date)', 'execute')), false, 'nobody but the member''s own my_day reads the card');
select is((select has_function_privilege('authenticated', 'private.streak_run(uuid,uuid)', 'execute')), false, 'nor the run');

select * from finish();
rollback;
