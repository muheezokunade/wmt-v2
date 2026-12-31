-- G-WR: the weekly goals review (Claude 5's plan, 17 Dec; Muheez: 1 A, 2 A, 3 B).
-- Switched off for every Space until Muheez turns it on. Opens on Sunday and stays open until
-- Monday's lock. Each goal's week (Monday to Sunday): days planned and days done, leaving out leave,
-- free, pardoned and paused days. For each goal, keep it or set an aim of days for next week (the
-- goal itself still changes only at month end, DEC-29). One reflection. 25 XP once a week, no coins.
-- Private to the member, in Download my data, and the month review shows "n of m weekly reviews".
-- A reminder at 8pm on Sunday if it isn't done.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(33);
-- The restore test runs this on a copy of a live group too, where a group may have it on. Only then is "no Space has it on" skipped: a fresh database
-- still checks it, because it has no people. Rolls back.
select set_config('wmt.live_on', (exists (select 1 from public.profiles) and exists (select 1 from public.space_settings where weekly_review))::text, true);

-- March 2027: Monday 1 March. The week under review is Monday 8 to Sunday 14 March.
select set_config('wmt.test_now', '2027-03-14 11:00+00', true);   -- Sunday 14 March, 12:00 Lagos
insert into auth.users (id, email) values
  ('a1e00000-0000-4000-8000-0000000000e1', 'gwr-u1@example.test'),
  ('a1e00000-0000-4000-8000-0000000000e2', 'gwr-u2@example.test');
insert into public.spaces (id, slug, name) values ('a1e00000-0000-4000-8000-0000000000a1', 'gwr-week', 'Week');
insert into public.space_settings (space_id) values ('a1e00000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id) values
  ('a1e00000-0000-4000-8000-0000000000a1', 'a1e00000-0000-4000-8000-0000000000e1'),
  ('a1e00000-0000-4000-8000-0000000000a1', 'a1e00000-0000-4000-8000-0000000000e2');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, position) values
  ('a1e00000-0000-4000-8000-0000000000b1', 'a1e00000-0000-4000-8000-0000000000a1', 'a1e00000-0000-4000-8000-0000000000e1', '2027-03-01', 'faith', 'Read Qur''an', 30, 'days', 0),
  ('a1e00000-0000-4000-8000-0000000000b2', 'a1e00000-0000-4000-8000-0000000000a1', 'a1e00000-0000-4000-8000-0000000000e1', '2027-03-01', 'health', 'Walk', 12, 'walks', 1),
  ('a1e00000-0000-4000-8000-0000000000b3', 'a1e00000-0000-4000-8000-0000000000a1', 'a1e00000-0000-4000-8000-0000000000e2', '2027-03-01', 'work', 'Ship', 4, 'releases', 0);
-- Read every day; Walk on Monday, Wednesday and Friday.
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from, schedule, days) values
  ('a1e00000-0000-4000-8000-0000000000c1', 'a1e00000-0000-4000-8000-0000000000a1', 'a1e00000-0000-4000-8000-0000000000e1', 'a1e00000-0000-4000-8000-0000000000b1', 'Read a page', false, '2027-03-01', 'daily', null),
  ('a1e00000-0000-4000-8000-0000000000c2', 'a1e00000-0000-4000-8000-0000000000a1', 'a1e00000-0000-4000-8000-0000000000e1', 'a1e00000-0000-4000-8000-0000000000b2', 'Walk 20 minutes', false, '2027-03-01', 'days', '{1,3,5}');
-- Read: done Monday to Friday. Saturday was leave. Sunday not yet. Walk: Monday and Friday.
alter table public.task_days disable trigger task_days_lock;   -- AUD-01: history is seeded, not ticked
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select 'a1e00000-0000-4000-8000-0000000000a1', 'a1e00000-0000-4000-8000-0000000000c1', 'a1e00000-0000-4000-8000-0000000000e1', d, true, d + time '18:00', gen_random_uuid()
  from generate_series('2027-03-08'::date, '2027-03-12'::date, interval '1 day') d;
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id) values
  ('a1e00000-0000-4000-8000-0000000000a1', 'a1e00000-0000-4000-8000-0000000000c2', 'a1e00000-0000-4000-8000-0000000000e1', '2027-03-08', true, '2027-03-08 18:00', gen_random_uuid()),
  ('a1e00000-0000-4000-8000-0000000000a1', 'a1e00000-0000-4000-8000-0000000000c2', 'a1e00000-0000-4000-8000-0000000000e1', '2027-03-12', true, '2027-03-12 18:00', gen_random_uuid());
alter table public.task_days enable trigger task_days_lock;
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values
  ('a1e00000-0000-4000-8000-0000000000a1', 'a1e00000-0000-4000-8000-0000000000e1', '2027-03-13', 'leave', 0, 0, 0);

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.as_owner() returns void language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

-- Switched off: nothing shows and nothing saves.
select is((select weekly_review from public.space_settings where space_id = 'a1e00000-0000-4000-8000-0000000000a1'), false,
  'switched off by default, for every Space');
select case when current_setting('wmt.live_on') = 'true' then skip('gwr_weekly_review: weekly_review has been switched on since it was made', 1) else
  is((select count(*)::int from public.space_settings where weekly_review), 0, 'no Space has it on, WMT included') end;
select pg_temp.act_as('a1e00000-0000-4000-8000-0000000000e1');
select is((public.weekly_review('a1e00000-0000-4000-8000-0000000000a1') ->> 'enabled')::boolean, false, 'off: the screen is told it is off');
select throws_ok($$ select public.save_weekly_review('a1e00000-0000-4000-8000-0000000000a1', '2027-03-08', '[]', 'x') $$, 'P0001', 'weekly_review_off',
  'off: a review can''t be saved');
select throws_ok($$ update public.space_settings set weekly_review = true where space_id = 'a1e00000-0000-4000-8000-0000000000a1' $$, '42501', null,
  'a member can''t turn it on');
select pg_temp.as_owner();
select is(private.queue_weekly_review_reminder('a1e00000-0000-4000-8000-0000000000a1', 'a1e00000-0000-4000-8000-0000000000e1', '2027-03-14 19:30+00'), 0,
  'off: no reminder');
update public.space_settings set weekly_review = true where space_id = 'a1e00000-0000-4000-8000-0000000000a1';

-- Saturday: not open yet.
select set_config('wmt.test_now', '2027-03-13 11:00+00', true);
select pg_temp.act_as('a1e00000-0000-4000-8000-0000000000e1');
select is((public.weekly_review('a1e00000-0000-4000-8000-0000000000a1') ->> 'open')::boolean, false, 'not open on Saturday');
select is(public.weekly_review('a1e00000-0000-4000-8000-0000000000a1') ->> 'opens_on', '2027-03-14', 'it says it opens on Sunday');

-- Sunday: open, for the week Monday 8 to Sunday 14 March.
select set_config('wmt.test_now', '2027-03-14 11:00+00', true);
select is((public.weekly_review('a1e00000-0000-4000-8000-0000000000a1') ->> 'open')::boolean, true, 'open on Sunday');
select is(public.weekly_review('a1e00000-0000-4000-8000-0000000000a1') ->> 'week', '2027-03-08', 'for the week that started on Monday');
select results_eq($$ select g ->> 'title', (g ->> 'planned')::int, (g ->> 'done')::int, (g ->> 'pct')::int
                      from jsonb_array_elements(public.weekly_review('a1e00000-0000-4000-8000-0000000000a1') -> 'goals') g $$,
  $$ values ('Read Qur''an', 6, 5, 83), ('Walk', 3, 2, 67) $$,
  'each goal: days planned (leave left out) and days done, and the %');

-- Saving: aims for next week and one reflection. 25 XP once, no coins.
select is(public.save_weekly_review('a1e00000-0000-4000-8000-0000000000a1', '2027-03-08',
            '[{"goal_id":"a1e00000-0000-4000-8000-0000000000b2","days":3}]', 'Walk after Asr, not after Isha'), 25, 'saved: 25 XP');
select is(public.save_weekly_review('a1e00000-0000-4000-8000-0000000000a1', '2027-03-08',
            '[{"goal_id":"a1e00000-0000-4000-8000-0000000000b2","days":2}]', 'Walk after Asr'), 0, 'edited the same week: no more XP');
select pg_temp.as_owner();
select results_eq($$ select count(*)::int, sum(amount)::int from public.xp_ledger where user_id = 'a1e00000-0000-4000-8000-0000000000e1' and reason = 'weekly_review' $$,
  $$ values (1, 25) $$, 'the weekly-review XP once, 25');
select is((select count(*)::int from public.coin_ledger where user_id = 'a1e00000-0000-4000-8000-0000000000e1'), 0, 'no coins');
select pg_temp.act_as('a1e00000-0000-4000-8000-0000000000e1');
select results_eq($$ select r -> 'review' ->> 'reflection', (r -> 'review' -> 'aims' -> 0 ->> 'days')::int
                      from (select public.weekly_review('a1e00000-0000-4000-8000-0000000000a1') r) x $$,
  $$ values ('Walk after Asr', 2) $$, 'the saved review shows, edited');
select is(public.weekly_review('a1e00000-0000-4000-8000-0000000000a1') #>> '{goals,1,next_aim}', '2', 'and each goal shows the aim set for next week');

-- Aims: days 1 to 7, and only her own goals in that week. The goal itself doesn't change (DEC-29).
select throws_ok($$ select public.save_weekly_review('a1e00000-0000-4000-8000-0000000000a1', '2027-03-08',
                      '[{"goal_id":"a1e00000-0000-4000-8000-0000000000b2","days":8}]', '') $$, 'P0001', 'bad_aim', 'an aim is 1 to 7 days');
select throws_ok($$ select public.save_weekly_review('a1e00000-0000-4000-8000-0000000000a1', '2027-03-08',
                      '[{"goal_id":"a1e00000-0000-4000-8000-0000000000b3","days":3}]', '') $$, 'P0001', 'bad_aim', 'not someone else''s goal');
select is((select target_value from public.goals where id = 'a1e00000-0000-4000-8000-0000000000b2'), 12, 'the goal''s target is unchanged');

-- Monday until the lock (23:00 Lagos): still last week's. After the lock: closed.
select set_config('wmt.test_now', '2027-03-15 21:30+00', true);   -- 22:30 Monday, Lagos
select is(public.weekly_review('a1e00000-0000-4000-8000-0000000000a1') ->> 'week', '2027-03-08', 'still open on Monday before the lock');
select set_config('wmt.test_now', '2027-03-15 22:30+00', true);   -- 23:30 Monday, Lagos
select is((public.weekly_review('a1e00000-0000-4000-8000-0000000000a1') ->> 'open')::boolean, false, 'closed after Monday''s lock');
select throws_ok($$ select public.save_weekly_review('a1e00000-0000-4000-8000-0000000000a1', '2027-03-08', '[]', 'late') $$, 'P0001', 'not_open',
  'and it can''t be saved late');

-- The next Sunday: the aim set last week, and how it went.
select set_config('wmt.test_now', '2027-03-21 11:00+00', true);
select is(public.weekly_review('a1e00000-0000-4000-8000-0000000000a1') #>> '{goals,1,aim}', '2', 'next week shows the aim she set');

-- The month review: "1 of 4 weekly reviews done" (weeks ending 7, 14, 21 and 28 March), and her answers.
select results_eq($$ select (r -> 'weekly' ->> 'done')::int, (r -> 'weekly' ->> 'of')::int, r -> 'weekly' -> 'answers' -> 0 ->> 'reflection'
                      from (select public.month_recap('a1e00000-0000-4000-8000-0000000000a1', '2027-03-01') r) x $$,
  $$ values (1, 4, 'Walk after Asr') $$, 'the month review counts the weekly reviews and shows the answers');

-- Private: nobody else reads it.
select pg_temp.act_as('a1e00000-0000-4000-8000-0000000000e2');
select is((select count(*)::int from public.weekly_reviews where user_id = 'a1e00000-0000-4000-8000-0000000000e1'), 0, 'nobody else reads it');
select is(jsonb_array_length(public.weekly_review('a1e00000-0000-4000-8000-0000000000a1') -> 'goals'), 1, 'another member sees only her own goals');

-- The 8pm Sunday reminder, once, only if it isn't done.
select pg_temp.as_owner();
select is(private.queue_weekly_review_reminder('a1e00000-0000-4000-8000-0000000000a1', 'a1e00000-0000-4000-8000-0000000000e2', '2027-03-14 18:30+00'), 0,
  'not before 8pm');
select is(private.queue_weekly_review_reminder('a1e00000-0000-4000-8000-0000000000a1', 'a1e00000-0000-4000-8000-0000000000e2', '2027-03-14 19:30+00'), 1,
  'at 8pm on Sunday, if it isn''t done');
select is(private.queue_weekly_review_reminder('a1e00000-0000-4000-8000-0000000000a1', 'a1e00000-0000-4000-8000-0000000000e1', '2027-03-14 19:30+00'), 0,
  'not once it''s done');
select is((select count(*)::int from public.notifications where dedupe_key = 'weekly-review:2027-03-08'), 1, 'one reminder, for the member who hadn''t done it');
select ok(pg_get_functiondef('private.queue_due_notifications()'::regprocedure) like '%queue_weekly_review_reminder%',
  'the notification job sends it');
select ok(pg_get_functiondef('public.export_my_data()'::regprocedure) like '%weekly_reviews%', 'it''s in Download my data');

select * from finish();
rollback;
