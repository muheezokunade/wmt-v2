-- COACH-CHANGE (the Reviewer, 26 Dec): an action with a new name is still the same action. The ticks already made count under it,
-- days that have been counted stay as they were, and the Qur'an reader's tick still finds it: when an admin says yes in the
-- middle of a month, and when the member changes it themselves for the new month. Synthetic people. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(18);

insert into auth.users (id, email) values ('c0ac3000-0000-4000-8000-0000000000e1', 'rename-1@example.test'), ('c0ac3000-0000-4000-8000-0000000000e2', 'rename-2@example.test');
insert into public.spaces (id, slug, name) values ('c0ac3000-0000-4000-8000-0000000000a1', 'rename-test', 'Rename test');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values ('c0ac3000-0000-4000-8000-0000000000a1', 'UTC', false);
insert into public.memberships (space_id, user_id, role, created_at) values
  ('c0ac3000-0000-4000-8000-0000000000a1', 'c0ac3000-0000-4000-8000-0000000000e1', 'member', '2027-02-20 12:00+00'),
  ('c0ac3000-0000-4000-8000-0000000000a1', 'c0ac3000-0000-4000-8000-0000000000e2', 'admin', '2027-02-20 12:00+00');
update public.profiles set time_zone = 'UTC' where id in ('c0ac3000-0000-4000-8000-0000000000e1', 'c0ac3000-0000-4000-8000-0000000000e2');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('c0ac3000-0000-4000-8000-0000000000b1', 'c0ac3000-0000-4000-8000-0000000000a1', 'c0ac3000-0000-4000-8000-0000000000e1', '2027-03-01', 'faith', 'Closer to the Qur''an', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, effective_from) values
  ('c0ac3000-0000-4000-8000-0000000000c1', 'c0ac3000-0000-4000-8000-0000000000a1', 'c0ac3000-0000-4000-8000-0000000000e1', 'c0ac3000-0000-4000-8000-0000000000b1', 'c0ac3000-0000-4000-8000-0000000000d1', 'Read 4 pages', '2027-03-01'),
  ('c0ac3000-0000-4000-8000-0000000000c2', 'c0ac3000-0000-4000-8000-0000000000a1', 'c0ac3000-0000-4000-8000-0000000000e1', 'c0ac3000-0000-4000-8000-0000000000b1', 'c0ac3000-0000-4000-8000-0000000000d2', 'Revise', '2027-03-01');

create function pg_temp.act_as(u int) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'c0ac3000-0000-4000-8000-0000000000e' || u, 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.the_space() returns uuid language sql as $$ select 'c0ac3000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.versions() returns text language sql security definer as $$
  select string_agg(title || ' ' || to_char(effective_from, 'DD Mon'), ', ' order by effective_from) from public.tasks where series_id = 'c0ac3000-0000-4000-8000-0000000000d1' $$;
-- The ticks of this action on every day, whichever version they were made on.
create function pg_temp.ticks() returns text language sql security definer as $$
  select string_agg(to_char(d.day, 'DD Mon'), ', ' order by d.day) from public.task_days d join public.tasks t on t.id = d.task_id
   where t.series_id = 'c0ac3000-0000-4000-8000-0000000000d1' and d.done $$;
create function pg_temp.counted() returns jsonb language sql security definer as $$
  select jsonb_agg(to_jsonb(r) order by r.day) from public.day_results r where r.user_id = 'c0ac3000-0000-4000-8000-0000000000e1' $$;
-- One page from the reader, as the app sends it: from the page and the total it's on now.
create function pg_temp.read_a_page(p_day date) returns void language sql as $$
  select public.complete_quran_reading(pg_temp.the_space(), gen_random_uuid(), p_day, (public.my_quran_progress(pg_temp.the_space()) ->> 'page')::int, (public.my_quran_progress(pg_temp.the_space()) ->> 'today_pages')::int, 1) $$;
create temporary table kept (k text primary key, v jsonb);
grant all on kept to authenticated;

-- 10 March: linked to the reader, and ticked by reading -------------------------------------------------------------------
select pg_temp.at('2027-03-10 12:00+00');
select pg_temp.act_as(1);
select public.save_quran_profile(pg_temp.the_space(), 1, 60, '', 'ayat', 30);
select public.link_quran_reader_action(pg_temp.the_space(), 'c0ac3000-0000-4000-8000-0000000000d1');
select pg_temp.read_a_page('2027-03-10');
select is(pg_temp.ticks(), '10 Mar', 'reading ticks the action it''s linked to');
reset role;
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values
  (pg_temp.the_space(), 'c0ac3000-0000-4000-8000-0000000000e1', '2027-03-09', 'missed', 2, 0, 0) on conflict do nothing;
insert into kept values ('counted', pg_temp.counted());
select isnt((select v from kept where k = 'counted'), null, 'setup: a day that has been counted');

-- A new name in the middle of the month: a request, and an admin's yes -------------------------------------------------------
select pg_temp.act_as(1);
insert into kept select 'request', to_jsonb(public.request_action_change('c0ac3000-0000-4000-8000-0000000000c1', 'edit', '{"title":"Read 2 pages","anchor":"after_fajr"}', 'Four pages was too much on a work day.'));
select is(pg_temp.versions(), 'Read 4 pages 01 Mar', 'asking changes nothing');
select throws_ok($$ select public.request_action_change('c0ac3000-0000-4000-8000-0000000000c1', 'edit', '{"title":"Read 1 page"}', 'Four pages was too much on a work day.') $$,
  'P0001', 'already_waiting', 'one open request for an action: a second is refused');
select pg_temp.act_as(2);
select lives_ok($$ select public.decide_action_request((select (v #>> '{}')::uuid from kept where k = 'request'), true) $$, 'an admin says yes');
select is(pg_temp.versions(), 'Read 4 pages 01 Mar, Read 2 pages 11 Mar', 'the new name starts the next day; today keeps the old one');
select is(pg_temp.ticks(), '10 Mar', 'the tick already made is still there');
select is(pg_temp.counted(), (select v from kept where k = 'counted'), 'and a day that has been counted is as it was');

select pg_temp.at('2027-03-12 12:00+00');
select pg_temp.act_as(1);
select is((public.my_quran_reader(pg_temp.the_space()) ->> 'action'), 'c0ac3000-0000-4000-8000-0000000000d1', 'the reader is still linked to it');
select pg_temp.read_a_page('2027-03-12');
select is(pg_temp.ticks(), '10 Mar, 12 Mar', 'reading ticks it under its new name');
select is((select ticks from public.my_goal_progress(pg_temp.the_space(), '2027-03-01')), 2, 'and both ticks count towards the goal');

-- A new name for the new month: the member's own change, in the window ----------------------------------------------------------
select pg_temp.at('2027-03-31 13:00+00');
select lives_ok($$ select public.confirm_month_plan(pg_temp.the_space(), '2027-04-01', '[{"goal_id":"c0ac3000-0000-4000-8000-0000000000b1","decision":"change"}]') $$, 'the goal is carried into April');
create function pg_temp.april() returns uuid language sql as $$ select id from public.goals where kept_from = 'c0ac3000-0000-4000-8000-0000000000b1' $$;
select lives_ok($$ select public.save_goal(jsonb_build_object('id', pg_temp.april(), 'space_id', pg_temp.the_space(), 'month', '2027-04-01', 'pillar', 'faith', 'title', 'Closer to the Qur''an', 'target_value', 30, 'target_unit', 'days',
  'actions', (select jsonb_agg(jsonb_build_object('id', id, 'title', case title when 'Read 2 pages' then 'Read after Fajr' else title end, 'anchor', anchor) order by title) from public.tasks where goal_id = pg_temp.april()))) $$, 'one action gets a new name');
select is(pg_temp.versions(), 'Read 4 pages 01 Mar, Read 2 pages 11 Mar, Read after Fajr 01 Apr', 'the same action, under its third name');
select is((select string_agg(title, ', ' order by title) from public.tasks where goal_id = pg_temp.april()), 'Read after Fajr, Revise', 'and the one that wasn''t touched is as it was');
select is(pg_temp.ticks(), '10 Mar, 12 Mar', 'March''s ticks are still its own');

select pg_temp.at('2027-04-02 12:00+00');
select pg_temp.read_a_page('2027-04-02');
select is(pg_temp.ticks(), '10 Mar, 12 Mar, 02 Apr', 'and reading in April ticks it too');
select is((select ticks from public.my_goal_progress(pg_temp.the_space(), '2027-03-01')), 2, 'March''s count hasn''t moved');

select * from finish();
rollback;
