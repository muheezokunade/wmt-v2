-- COACH-PAST: how past goals went, in words. Off by default, the member's own only, and the same answer whether days were
-- excused or the actions were simply not there.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select no_plan();
-- Whole months are written at once: a tick on a day that has closed is refused otherwise.
alter table public.task_days disable trigger user;

-- u: '1' the member we follow, '2' somebody else, '3' excused days, '4' the same without them.
insert into auth.users (id, email) select ('c0ac1000-0000-4000-8000-0000000000e' || u)::uuid, 'past-' || u || '@example.test' from generate_series(1, 4) u;
insert into public.spaces (id, slug, name) values ('c0ac1000-0000-4000-8000-0000000000a1', 'coach-past', 'One');
insert into public.space_settings (space_id) values ('c0ac1000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, role)
select 'c0ac1000-0000-4000-8000-0000000000a1', ('c0ac1000-0000-4000-8000-0000000000e' || u)::uuid, 'member' from generate_series(1, 4) u;

create function pg_temp.uid(u int) returns uuid language sql as $$ select ('c0ac1000-0000-4000-8000-0000000000e' || u)::uuid $$;
create function pg_temp.act_as(u int) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(u), 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end $$;
create function pg_temp.as_postgres() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
create function pg_temp.a_goal(u int, p_month date, p_title text) returns uuid language sql as $$
  insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit)
  values ('c0ac1000-0000-4000-8000-0000000000a1', pg_temp.uid(u), p_month, 'learning', p_title, 30, 'days') returning id $$;
create function pg_temp.an_action(u int, p_goal uuid, p_title text, p_anchor public.time_anchor, p_excused boolean default false, p_from date default null) returns uuid language sql as $$
  insert into public.tasks (space_id, owner_id, goal_id, title, anchor, effective_from, excused)
  select space_id, owner_id, id, p_title, p_anchor, coalesce(p_from, month), p_excused from public.goals where id = p_goal returning id $$;
create function pg_temp.closed(u int, p_from date, p_to date, p_status public.day_status default 'met') returns void language sql as $$
  insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
  select 'c0ac1000-0000-4000-8000-0000000000a1', pg_temp.uid(u), d::date, p_status, 1, 1, 100 from generate_series(p_from, p_to, interval '1 day') d
  on conflict (space_id, user_id, day) do update set status = excluded.status $$;
create function pg_temp.ticked(p_task uuid, p_from date, p_to date) returns void language sql as $$
  insert into public.task_days (task_id, space_id, owner_id, day, done, ticked_at, mutation_id)
  select t.id, t.space_id, t.owner_id, d::date, true, now(), gen_random_uuid() from public.tasks t, generate_series(p_from, p_to, interval '1 day') d where t.id = p_task $$;
create function pg_temp.rows_of(u int, p_today date default '2026-12-26') returns jsonb language sql as $$
  select private.coach_past_rows('c0ac1000-0000-4000-8000-0000000000a1', pg_temp.uid(u), p_today) $$;
create temporary table kept (name text primary key, id uuid);
grant select on kept to authenticated;

-- What counts ----------------------------------------------------------------------------------------------------------
select is(pg_temp.rows_of(1), '[]'::jsonb, 'a new member: nothing');
insert into kept select 'read', pg_temp.a_goal(1, '2026-11-01', 'Read every day');
insert into kept select 'read1', pg_temp.an_action(1, (select id from kept where name = 'read'), 'Read', 'any_time');
select pg_temp.closed(1, '2026-11-01', '2026-11-07');
select pg_temp.ticked((select id from kept where name = 'read1'), '2026-11-01', '2026-11-07');
select is(pg_temp.rows_of(1), '[]'::jsonb, 'seven days are too few for a line');
select pg_temp.closed(1, '2026-11-08', '2026-11-10');
select is(pg_temp.rows_of(1), '[{"what":"goal","title":"Read every day","month":"November","word":"mostly"}]'::jsonb, '7 of 10: more often than not');
select pg_temp.ticked((select id from kept where name = 'read1'), '2026-11-08', '2026-11-08');
select is(pg_temp.rows_of(1) -> 0 ->> 'word', 'well', '8 of 10 went well');
select pg_temp.closed(1, '2026-11-11', '2026-11-20');
select is(pg_temp.rows_of(1) -> 0 ->> 'word', 'half', '8 of 20: about half');
select pg_temp.closed(1, '2026-11-21', '2026-11-21');
select is(pg_temp.rows_of(1) -> 0 ->> 'word', 'hard', '8 of 21 was hard');
select pg_temp.closed(1, '2026-11-09', '2026-11-21', 'leave');
select is(pg_temp.rows_of(1), '[{"what":"goal","title":"Read every day","month":"November","word":"well"}]'::jsonb, 'leave doesn''t count, and nothing says it was there');
select pg_temp.closed(1, '2026-11-09', '2026-11-13', 'pardoned'); select pg_temp.closed(1, '2026-11-14', '2026-11-16', 'paused');
select pg_temp.closed(1, '2026-11-17', '2026-11-18', 'free'); select pg_temp.closed(1, '2026-11-19', '2026-11-21', 'no_tasks');
select is(pg_temp.rows_of(1) -> 0 ->> 'word', 'well', 'nor do pardoned, paused and free days');

-- The share is of the actions, not of days with a tick (one of three every day isn't "well").
insert into kept select 'read2', pg_temp.an_action(1, (select id from kept where name = 'read'), 'Write a line', 'any_time');
insert into kept select 'read3', pg_temp.an_action(1, (select id from kept where name = 'read'), 'Revise', 'any_time');
select is(pg_temp.rows_of(1) -> 0 ->> 'word', 'hard', 'one of three actions a day was hard, though every day has a tick');

update public.goals set title = 'Read more' where id = (select id from kept where name = 'read');
select is(pg_temp.rows_of(1) -> 0 ->> 'title', 'Read more', 'the title as it is now');
select is(jsonb_array_length(pg_temp.rows_of(1, '2027-02-01')), 0, 'nothing from more than two months before');
select is(jsonb_array_length(pg_temp.rows_of(1, '2027-01-31')), 1, 'and two before still counts');
select is(pg_temp.rows_of(1, '2026-11-08'), '[]'::jsonb, 'today itself is never counted');
select is(pg_temp.rows_of(1, '2026-11-20') -> 0 -> 'month', 'null'::jsonb, 'this month has no name');
update public.goals set dropped_from = '2026-11-20' where id = (select id from kept where name = 'read');
select is(pg_temp.rows_of(1), '[]'::jsonb, 'a goal they dropped gives no line');
update public.goals set dropped_from = null where id = (select id from kept where name = 'read');
select ok(pg_temp.rows_of(1)::text !~ '[0-9]', 'no number anywhere');

-- A tick switched off by accident and put back: the day as it stands now, never as it was first counted --------------------
insert into kept select 'back', pg_temp.a_goal(2, '2026-11-01', 'Walk every day');
insert into kept select 'back1', pg_temp.an_action(2, (select id from kept where name = 'back'), 'Walk', 'any_time');
select pg_temp.closed(2, '2026-11-01', '2026-11-10');
select pg_temp.ticked((select id from kept where name = 'back1'), '2026-11-01', '2026-11-08');
select is(pg_temp.rows_of(2) -> 0 ->> 'word', 'well', 'before: 8 of 10 went well');
update public.task_days set done = false where task_id = (select id from kept where name = 'back1') and day in ('2026-11-07', '2026-11-08');
update public.day_results set status = 'missed', tasks_done = 0, pct = 0 where user_id = pg_temp.uid(2) and day in ('2026-11-07', '2026-11-08');
select is(pg_temp.rows_of(2) -> 0 ->> 'word', 'mostly', 'two ticks switched off, and the days closed as missed: 6 of 10');
update public.task_days set done = true where task_id = (select id from kept where name = 'back1') and day in ('2026-11-07', '2026-11-08');
select is(pg_temp.rows_of(2) -> 0 ->> 'word', 'well', 'put back: as before, at once, even while the days still say missed');
update public.day_results set status = 'met', tasks_done = 1, pct = 100 where user_id = pg_temp.uid(2) and day in ('2026-11-07', '2026-11-08');
select is(pg_temp.rows_of(2) -> 0 ->> 'word', 'well', 'and the same once they''re counted again');
delete from public.goals where owner_id = pg_temp.uid(2);
delete from public.day_results where user_id = pg_temp.uid(2);

-- Part of the day and the harder weekday -----------------------------------------------------------------------------------
delete from public.goals where owner_id = pg_temp.uid(1);
delete from public.day_results where user_id = pg_temp.uid(1);
select is(pg_temp.rows_of(1), '[]'::jsonb, 'a deleted goal gives no line');
insert into kept select 'day-' || m, pg_temp.a_goal(1, ('2026-' || m || '-01')::date, 'My day') from unnest(array['10', '11', '12']) m;
insert into kept select 'am-' || m, pg_temp.an_action(1, (select id from kept where name = 'day-' || m), 'Morning one', 'after_fajr') from unnest(array['10', '11', '12']) m;
insert into kept select 'pm-' || m, pg_temp.an_action(1, (select id from kept where name = 'day-' || m), 'Evening one', 'after_isha') from unnest(array['10', '11', '12']) m;
select pg_temp.closed(1, '2026-10-01', '2026-12-25');
-- Every morning but Mondays; evenings one day in two.
insert into public.task_days (task_id, space_id, owner_id, day, done, ticked_at, mutation_id)
select t.id, t.space_id, t.owner_id, r.day, true, now(), gen_random_uuid() from public.day_results r join public.goals g on g.owner_id = r.user_id and g.month = date_trunc('month', r.day)
  join public.tasks t on t.goal_id = g.id where r.user_id = pg_temp.uid(1) and extract(isodow from r.day) <> 1 and (t.title = 'Morning one' or extract(day from r.day)::int % 2 = 0);
select is(jsonb_path_query_array(pg_temp.rows_of(1), '$[*].what'), '["goal","goal","goal","part","weekday"]'::jsonb, 'goals first, then the two about the whole day');
select is(jsonb_path_query_array(pg_temp.rows_of(1), '$[*] ? (@.what == "goal").month'), '[null,"November","October"]'::jsonb, 'this month first');
select is(pg_temp.rows_of(1) -> 3, '{"what":"part","better":"morning"}'::jsonb, 'mornings go better');
select is(pg_temp.rows_of(1) -> 4, '{"what":"weekday","day":1}'::jsonb, 'and Mondays are harder');
select is(jsonb_path_query_array(pg_temp.rows_of(1, '2026-11-09'), '$[*] ? (@.what == "weekday")'), '[]'::jsonb, 'five Mondays aren''t enough to say so');
select ok(pg_temp.rows_of(1, '2026-10-08') = '[]'::jsonb, 'a week says nothing about the day either');

-- Excused days, or the actions simply not there: exactly the same ------------------------------------------------------------
-- 3 has an action that rests on her excused days, 12 to 18 December. 4 has the same action, which just wasn't due then.
update public.profiles set gender = 'sister' where id in (pg_temp.uid(3), pg_temp.uid(4));
insert into kept select 'x-' || u || m, pg_temp.a_goal(u, ('2026-' || m || '-01')::date, 'Read Qur''an after Fajr') from (values (3), (4)) v (u), unnest(array['11', '12']) m;
insert into kept select 'w-' || u || m, pg_temp.a_goal(u, ('2026-' || m || '-01')::date, 'Walk') from (values (3), (4)) v (u), unnest(array['11', '12']) m;
insert into kept select 'xt-' || u || m, pg_temp.an_action(u, (select id from kept where name = 'x-' || u || m), 'Read', 'after_fajr', u = 3) from (values (3), (4)) v (u), unnest(array['11', '12']) m;
insert into kept select 'wt-' || u || m, pg_temp.an_action(u, (select id from kept where name = 'w-' || u || m), 'Walk', 'evening') from (values (3), (4)) v (u), unnest(array['11', '12']) m;
update public.goals set position = 1 where title = 'Walk' and owner_id in (pg_temp.uid(3), pg_temp.uid(4));
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.uid(3), '2026-12-12', '2026-12-19');
update public.tasks set effective_to = '2026-12-11' where id = (select id from kept where name = 'xt-412');
insert into kept select 'xt-412b', pg_temp.an_action(4, (select id from kept where name = 'x-412'), 'Read', 'after_fajr', false, '2026-12-19');
select pg_temp.closed(u, '2026-11-01', '2026-12-25') from (values (3), (4)) v (u);
insert into public.task_days (task_id, space_id, owner_id, day, done, ticked_at, mutation_id)
select t.id, t.space_id, t.owner_id, r.day, true, now(), gen_random_uuid() from public.day_results r join public.goals g on g.owner_id = r.user_id and g.month = date_trunc('month', r.day)
  join public.tasks t on t.goal_id = g.id and r.day between t.effective_from and coalesce(t.effective_to, 'infinity')
 where r.user_id in (pg_temp.uid(3), pg_temp.uid(4)) and extract(day from r.day)::int % 3 <> 0
   and not (t.title = 'Read' and r.day between '2026-12-12' and '2026-12-18');
select isnt(pg_temp.rows_of(3), '[]'::jsonb, 'she has lines');
select is(pg_temp.rows_of(3)::text, pg_temp.rows_of(4)::text, 'excused, or not there: the same text, letter for letter');
select is(pg_temp.rows_of(3, d::date)::text, pg_temp.rows_of(4, d::date)::text, 'the same on ' || to_char(d, 'FMDD Mon'))
  from generate_series('2026-12-08'::date, '2026-12-26', interval '3 days') d;
-- Most of the month excused: under 8 days, so no line, like a goal that began late.
update public.excused_periods set starts_on = '2026-12-05', ends_on = '2026-12-19' where user_id = pg_temp.uid(3);
update public.tasks set effective_to = '2026-12-04' where id = (select id from kept where name = 'xt-412');
update public.tasks set effective_from = '2026-12-19' where id = (select id from kept where name = 'xt-412b');
select is(pg_temp.rows_of(3, '2026-12-22')::text, pg_temp.rows_of(4, '2026-12-22')::text, 'and the same when it takes a goal under 8 days');
select is(jsonb_path_query_array(pg_temp.rows_of(3, '2026-12-22'), '$[*] ? (@.month == null && @.what == "goal").title'), '["Walk"]'::jsonb, 'that goal has no line this month, and nothing says why');
select ok(pg_temp.rows_of(3, '2026-12-22')::text !~* 'excused|left out|paus|leave', 'nothing hints at it');

-- Who may use it ---------------------------------------------------------------------------------------------------------
update public.platform_flags set enabled = true where key = 'coach';
insert into private.coach_people (user_id) values (pg_temp.uid(1)), (pg_temp.uid(2));
select is((select enabled from public.platform_flags where key = 'coach_past'), false, 'its own flag is off by default');
select pg_temp.act_as(1);
select lives_ok($$ select public.coach_agree('2026-12-28', true) $$, 'they agree to the coach');
select ok(not public.my_coach() ? 'past', 'the flag off: the app isn''t even told about it');
select throws_ok($$ select public.coach_past_set('c0ac1000-0000-4000-8000-0000000000a1', true, '2026-12-28') $$, '22023', 'closed', 'and it can''t be turned on');
select pg_temp.as_postgres();
update public.platform_flags set enabled = true where key = 'coach_past';
select pg_temp.act_as(1);
select is(public.my_coach() -> 'past', 'false'::jsonb, 'the flag on: offered, and off');
select is(public.my_coach_past('c0ac1000-0000-4000-8000-0000000000a1'), '[]'::jsonb, 'off: nothing');
select throws_ok($$ select public.coach_past_set('c0ac1000-0000-4000-8000-0000000000a1', true, '2026-01-01') $$, '22023', 'old_version', 'only the words as they are now');
select lives_ok($$ select public.coach_past_set('c0ac1000-0000-4000-8000-0000000000a1', true, '2026-12-28') $$, 'on');
select is(public.my_coach() -> 'past', 'true'::jsonb, 'and it says so');
select pg_temp.as_postgres();
select is((select count(*)::int from public.coach_consents where user_id = pg_temp.uid(1) and past_version = '2026-12-28' and past_on_at is not null and past_off_at is null), 1, 'the version and the date are kept');
-- The same call as the member's app and the Worker, on real dates.
delete from public.day_results where user_id = pg_temp.uid(1); delete from public.goals where owner_id = pg_temp.uid(1);
insert into kept select 'now', pg_temp.a_goal(1, (date_trunc('month', private.member_today(pg_temp.uid(1))) - interval '1 month')::date, 'Last month');
insert into kept select 'nowt', pg_temp.an_action(1, (select id from kept where name = 'now'), 'Do it', 'any_time');
select pg_temp.closed(1, month, month + 9) from public.goals where id = (select id from kept where name = 'now');
select pg_temp.act_as(1);
select is(public.my_coach_past('c0ac1000-0000-4000-8000-0000000000a1') -> 0 ->> 'word', 'hard', 'their own lines');
select pg_temp.act_as(2);
select is(public.my_coach_past('c0ac1000-0000-4000-8000-0000000000a1'), '[]'::jsonb, 'another member gets none of them');
select throws_ok($$ select public.coach_past_set('c0ac1000-0000-4000-8000-0000000000a1', true, '2026-12-28') $$, '22023', 'not_agreed', 'and can''t turn it on before agreeing to the coach');
select throws_ok($$ select private.coach_past_rows('c0ac1000-0000-4000-8000-0000000000a1', pg_temp.uid(1), current_date) $$, '42501', null, 'nor ask about somebody else');
select pg_temp.act_as(1);
select lives_ok($$ select public.coach_past_set('c0ac1000-0000-4000-8000-0000000000a1', false, null) $$, 'off again');
select is(public.my_coach_past('c0ac1000-0000-4000-8000-0000000000a1'), '[]'::jsonb, 'and nothing comes');
select lives_ok($$ select public.coach_past_set('c0ac1000-0000-4000-8000-0000000000a1', true, '2026-12-28') $$, 'on once more');
select public.coach_stop();
select is(public.my_coach_past('c0ac1000-0000-4000-8000-0000000000a1'), '[]'::jsonb, 'Stop turns it off');
select public.coach_agree('2026-12-28', true);
select is(public.my_coach() -> 'past', 'false'::jsonb, 'and agreeing again leaves it off');
select ok(public.export_my_data()::text ~ 'past_version', 'Download my data has the switch');
select pg_temp.as_postgres();
select pg_temp.act_as(1);
select public.coach_past_set('c0ac1000-0000-4000-8000-0000000000a1', true, '2026-12-28');
select pg_temp.as_postgres();
delete from private.coach_people where user_id = pg_temp.uid(1);
select pg_temp.act_as(1);
select is(public.my_coach_past('c0ac1000-0000-4000-8000-0000000000a1'), '[]'::jsonb, 'off the list: nothing');
select pg_temp.as_postgres();
set local role anon;
select throws_ok($$ select public.my_coach_past('c0ac1000-0000-4000-8000-0000000000a1') $$, '42501', null, 'nobody signed out can ask');
reset role;
select * from finish();
rollback;
