-- COACH-RAMADAN: a plan that runs from 1 Ramadan to its last day, moves with the moon, and touches nobody else's goals. Made-up people in Lagos.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select no_plan();

create function pg_temp.u(n int) returns uuid language sql as $$ select ('4a3a0000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select '4a3a0000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(n int) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end $$;
create function pg_temp.as_postgres() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
create function pg_temp.job() returns void language plpgsql as $$ begin
  delete from private.producer_progress where producer = 'recurring'; perform private.queue_due_notifications(); end $$;
create function pg_temp.plan(p_new uuid default null, p_title text default 'A steady Ramadan') returns jsonb language sql as $$
  select jsonb_build_object('space_id', pg_temp.s(), 'month', '2027-02-01', 'new_id', p_new, 'pillar', 'faith', 'title', p_title, 'target_value', 30, 'target_unit', 'actions',
    'actions', '[{"title":"Read 2 pages before suhoor","schedule":"daily","anchor":"at_time","at_time":"04:30"},{"title":"Call my mother","schedule":"days","days":[0,3,5],"anchor":"after_asr"}]'::jsonb) $$;
create function pg_temp.save(n int, p jsonb default pg_temp.plan()) returns uuid language plpgsql as $$ declare v uuid; begin
  perform pg_temp.act_as(n); v := public.save_ramadan_plan(p); perform pg_temp.as_postgres(); return v; end $$;
create function pg_temp.due(n int, p_day date) returns text language sql as $$
  select coalesce(string_agg(t.title, ', ' order by t.title), 'nothing') from private.tasks_on(pg_temp.s(), pg_temp.u(n), p_day) t where t.builtin is null $$;
create function pg_temp.dates(n int, p_month date default '2027-02-01') returns text language sql as $$
  select string_agg(g.starts_on || ' to ' || g.ends_on || ' target ' || g.target_value || ' from ' || (select string_agg(distinct t.effective_from::text, ',') from public.tasks t where t.goal_id = g.id), ' | ' order by g.created_at)
    from public.goals g where g.owner_id = pg_temp.u(n) and g.month = p_month and g.ramadan_year is not null $$;
create function pg_temp.moon(p_starts date, p_ends date) returns void language sql as $$ update private.ramadan_periods set starts_on = p_starts, ends_on = p_ends where hijri_year = 1448 $$;

select pg_temp.at('2027-01-31 08:00+00');
insert into auth.users (id, email) select pg_temp.u(n), 'ram-u' || n || '@example.test' from generate_series(1, 30) n;
update public.profiles set gender = 'sister', first_name = 'Ram', time_zone = 'Africa/Lagos' where id in (select pg_temp.u(n) from generate_series(1, 30) n);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'ram-one', 'Ramadan');
insert into public.space_settings (space_id, salah_built_in, use_member_time_zone, lock_time) values (pg_temp.s(), false, true, '23:00');
insert into public.memberships (space_id, user_id, role, created_at) select pg_temp.s(), pg_temp.u(n), 'member', '2027-01-02 09:00+00' from generate_series(1, 29) n;

update public.platform_flags set enabled = true where key in ('coach', 'coach_back');
update private.coach_settings set calls_on = true;
insert into private.coach_people (user_id) select pg_temp.u(n) from generate_series(1, 30) n where n <> 29;
insert into public.coach_consents (user_id, version, adult) select pg_temp.u(n), (select consent_version from private.coach_settings), true from generate_series(1, 30) n;

-- Off by default -------------------------------------------------------------------------------------------------------
select is((select enabled from public.platform_flags where key = 'coach_ramadan'), false, 'the flag is off by default');
select pg_temp.at('2027-02-02 08:00+00');
select pg_temp.act_as(1);
select is(public.my_coach() ? 'ramadan', false, 'off: the app isn''t told there''s a Ramadan to plan');
select throws_ok($$ select public.save_ramadan_plan(pg_temp.plan()) $$, '22023', 'closed', 'off: nothing can be saved');
select pg_temp.as_postgres();
update public.platform_flags set enabled = true where key = 'coach_ramadan';

-- When it can be planned -------------------------------------------------------------------------------------------------
create function pg_temp.offered(p_ts text, n int default 1) returns jsonb language plpgsql as $$ declare v jsonb; begin
  perform pg_temp.at(p_ts); perform pg_temp.act_as(n); v := public.my_coach() -> 'ramadan'; perform pg_temp.as_postgres(); return v; end $$;
select is(pg_temp.offered('2027-01-31 22:30+00'), null, '31 January: not yet');
select is(pg_temp.offered('2027-01-31 23:30+00'), '{"starts":"2027-02-08","ends":"2027-03-08","begun":false}'::jsonb, 'half past midnight on 1 February in Lagos: open');
select is(pg_temp.offered('2027-02-07 12:00+00'), '{"starts":"2027-02-08","ends":"2027-03-08","begun":false}'::jsonb, 'the day before');
select is(pg_temp.offered('2027-02-15 12:00+00'), '{"starts":"2027-02-16","ends":"2027-03-08","begun":true}'::jsonb, 'halfway: from tomorrow');
select is(pg_temp.offered('2027-03-07 12:00+00'), '{"starts":"2027-03-08","ends":"2027-03-08","begun":true}'::jsonb, 'one day left');
select is(pg_temp.offered('2027-03-08 12:00+00'), null, 'the last day: no whole day is left');
select is(pg_temp.offered('2027-02-02 12:00+00', 30), null, 'not in this group: nothing');
select is(pg_temp.offered('2027-02-02 12:00+00', 29), null, 'not one of the people the coach is open to: nothing');
select throws_ok($$ select pg_temp.save(30) $$, '42501', 'not_a_member', 'and nothing saved');

-- Saved ------------------------------------------------------------------------------------------------------------------
select pg_temp.at('2027-02-02 08:00+00');
select pg_temp.save(1, pg_temp.plan('4a3a0000-0000-4000-9000-000000000001'));
select is(pg_temp.dates(1), '2027-02-08 to 2027-03-08 target 30 from 2027-02-08', 'the actions start on 1 Ramadan, read from the table');
select is(pg_temp.save(1, pg_temp.plan('4a3a0000-0000-4000-9000-000000000001')), '4a3a0000-0000-4000-9000-000000000001'::uuid, 'the same tap sent twice is one goal');
select is(pg_temp.dates(1), '2027-02-08 to 2027-03-08 target 30 from 2027-02-08', 'and still starts on 1 Ramadan');
select is((select count(*)::int from public.tasks where owner_id = pg_temp.u(1)), 2, 'with each action once');
select is((select bool_or(must) from public.tasks where owner_id = pg_temp.u(1)), false, 'none is a MUST');
select is(pg_temp.due(1, '2027-02-07'), 'nothing', 'the day before: nothing on Today, nothing to miss');
select is(pg_temp.due(1, '2027-02-08'), 'Read 2 pages before suhoor', 'Monday 8 February: the daily one');
select is(pg_temp.due(1, '2027-02-10'), 'Call my mother, Read 2 pages before suhoor', 'Wednesday: both');
select pg_temp.act_as(1);
select throws_ok($$ select public.save_ramadan_plan(pg_temp.plan() || '{"id":"4a3a0000-0000-4000-9000-000000000001"}') $$, '22023', 'only_new_goals', 'only a new goal');
select throws_ok($$ select public.save_ramadan_plan(pg_temp.plan() || '{"actions":[]}') $$, 'P0001', 'needs_an_action', 'save_goal''s own rules still hold');
select throws_ok($$ select private.ramadan_to_plan(current_date) $$, '42501', null, 'a member can''t call the helpers');
select throws_ok($$ update public.goals set ends_on = '2027-12-31' $$, '42501', null, 'or change the days');
select pg_temp.act_as(2);
select is((select count(*)::int from public.goals where owner_id = pg_temp.u(1)), 0, 'nobody else sees it');
select pg_temp.as_postgres();
set local role anon;
select throws_ok($$ select public.save_ramadan_plan('{}') $$, '42501', null, 'nor can somebody signed out save one');
reset role;
select pg_temp.act_as(1);
select lives_ok($$ select public.add_goal_actions('4a3a0000-0000-4000-9000-000000000001', '[{"title":"One more small thing"}]') $$, 'an action added before Ramadan');
select pg_temp.as_postgres();
select is((select effective_from from public.tasks where title = 'One more small thing'), '2027-02-08'::date, 'starts with it, not tomorrow');
delete from public.tasks where title = 'One more small thing';

-- The chat. --------------------------------------------------------------------------------------------------------------------
create function pg_temp.turn(n int) returns uuid language sql as $$ select ('4a3a0000-0000-4000-9001-00000000' || lpad(n::text, 4, '0'))::uuid $$;
create function pg_temp.send(n int, p_turn int, p_session uuid default null, p_ramadan boolean default true, p_back boolean default false, p_for uuid default null) returns jsonb language plpgsql as $$ declare v jsonb; begin
  execute 'set local role service_role';
  v := public.coach_turn_begin(pg_temp.u(n), pg_temp.s(), p_session, pg_temp.turn(p_turn), '2027-02-01', '{Study}', '{}', 'Mornings are quiet', 'pretend', 1000, p_for, p_back, p_ramadan);
  if v ? 'call' then perform public.coach_turn_end((v ->> 'call')::uuid, pg_temp.turn(p_turn), '{"kind":"ask","say":"When?","choices":[]}', 1, 'ok'); end if;
  execute 'reset role'; return v; end $$;
create temp table chat as select pg_temp.send(9, 1) v;
select is((select v -> 'ramadan' from chat), 'true'::jsonb, 'the Worker is told it''s this chat');
select is((select v::text ~ '2027-0[23]' from chat), false, 'and never the dates');
select is((select v -> 'areas' from chat), '[]'::jsonb, 'no areas');
select pg_temp.act_as(9);
select is(public.my_coach() -> 'session' -> 'ramadan', 'true'::jsonb, 'opened again, the app knows which chat it is');
select pg_temp.as_postgres();
select is(pg_temp.send(9, 2, (select (v ->> 'session_id')::uuid from chat), false) -> 'ramadan', 'true'::jsonb, 'the database says so on later messages, not the app');
select is(pg_temp.send(10, 3, null, false) ? 'ramadan', false, 'an ordinary chat is as it was');
select throws_ok($$ select pg_temp.send(11, 4, null, true, true) $$, '22023', 'bad_request', 'never "Back on track" as well');
select throws_ok($$ select pg_temp.send(11, 5, null, true, false, '4a3a0000-0000-4000-9000-000000000001') $$, '22023', 'bad_request', 'or about one goal');
select pg_temp.at('2027-03-08 09:00+00');
select is(pg_temp.send(9, 6, (select (v ->> 'session_id')::uuid from chat)) ->> 'error', 'ended', 'on the last day an open chat ends');
select is(pg_temp.send(12, 7) ->> 'error', 'closed', 'and no new one starts');
select pg_temp.at('2027-02-02 08:00+00');
update public.platform_flags set enabled = false where key = 'coach_ramadan';
select is(pg_temp.send(9, 8, (select (v ->> 'session_id')::uuid from chat)) ->> 'error', 'ended', 'switched off: the open chat ends');
select is(pg_temp.send(12, 9) ->> 'error', 'closed', 'and none starts');
update public.platform_flags set enabled = true where key = 'coach_ramadan';
select is((select count(*)::int from pg_proc where proname = 'coach_turn_begin'), 1, 'one function of that name');

-- An ordinary goal of the same month, by the same person and by others.
create function pg_temp.ordinary(n int, p_title text default 'Walk') returns uuid language plpgsql as $$ declare v uuid; begin
  perform pg_temp.act_as(n);
  v := public.save_goal(jsonb_build_object('space_id', pg_temp.s(), 'month', '2027-02-01', 'pillar', 'health', 'title', p_title, 'target_value', 20, 'target_unit', 'walks',
    'actions', jsonb_build_array(jsonb_build_object('title', p_title || ' daily'))));
  perform pg_temp.as_postgres(); return v; end $$;
select pg_temp.ordinary(1); select pg_temp.ordinary(2);
select is(pg_temp.due(2, '2027-02-03'), 'Walk daily', 'an ordinary goal starts tomorrow, as always');

-- The moon, before it starts ----------------------------------------------------------------------------------------------
select pg_temp.save(n) from generate_series(3, 6) n;
update public.goals set target_value = private.plan_ticks(id, starts_on, '2027-02-28') where owner_id = pg_temp.u(3);
select is(pg_temp.dates(3), '2027-02-08 to 2027-03-08 target 30 from 2027-02-08', 'setup: 21 days and 9 calls, the app''s own count');
update public.goals set target_value = 25 where owner_id = pg_temp.u(4) and ramadan_year is not null;
select pg_temp.moon('2027-02-09', '2027-03-09');
select is(pg_temp.dates(3), '2027-02-09 to 2027-03-09 target 29 from 2027-02-09', 'a day later: the plan moves, and the app''s own target is counted again');
select is(pg_temp.dates(4), '2027-02-09 to 2027-03-09 target 25 from 2027-02-09', 'a target they typed stays');
select is(pg_temp.due(3, '2027-02-08') || ' | ' || pg_temp.due(3, '2027-02-09'), 'nothing | Read 2 pages before suhoor', 'nothing on the 8th any more');
select is((select string_agg(distinct effective_from::text, ',') from public.tasks t join public.goals g on g.id = t.goal_id where g.ramadan_year is null and g.space_id = pg_temp.s()), '2027-02-03', 'ordinary goals don''t move');
select pg_temp.moon('2027-02-07', '2027-03-08');
select is(pg_temp.dates(3), '2027-02-07 to 2027-03-08 target 32 from 2027-02-07', 'a day earlier (a Sunday, so a call too)');
select pg_temp.moon('2027-02-08', '2027-03-08');
select is(pg_temp.dates(3), '2027-02-08 to 2027-03-08 target 30 from 2027-02-08', 'and back');

-- The moon, once the first day has come. Nothing is ever added to a day that has begun.
select pg_temp.at('2027-02-07 20:00+00');
select pg_temp.moon('2027-02-07', '2027-03-08');
select is(pg_temp.dates(3), '2027-02-08 to 2027-03-08 target 30 from 2027-02-08', 'told in the evening that it began today: the plan still starts tomorrow');
select pg_temp.moon('2027-02-08', '2027-03-08');
select pg_temp.at('2027-02-08 07:00+00');
insert into public.task_days (space_id, owner_id, task_id, day, done, ticked_at, mutation_id) select space_id, owner_id, id, '2027-02-08', true, '2027-02-08 06:00+00', gen_random_uuid() from public.tasks where owner_id in (pg_temp.u(1), pg_temp.u(5)) and title like 'Read%';
select pg_temp.moon('2027-02-09', '2027-03-09');
select is(pg_temp.dates(5), '2027-02-08 to 2027-03-09 target 30 from 2027-02-08', 'they had ticked it already: their day stays, and only the end moves');
select is(pg_temp.dates(3) || ' ' || pg_temp.due(3, '2027-02-08'), '2027-02-09 to 2027-03-09 target 29 from 2027-02-09 nothing', 'not ticked: today was no fast, so there''s nothing to miss');
select pg_temp.at('2027-02-12 07:00+00');
select pg_temp.moon('2027-02-08', '2027-03-08');
select is(pg_temp.dates(3), '2027-02-09 to 2027-03-08 target 29 from 2027-02-09', 'days gone by are never added');
delete from public.task_days where space_id = pg_temp.s();

-- Halfway ------------------------------------------------------------------------------------------------------------------
select pg_temp.at('2027-02-15 09:00+00');
select pg_temp.save(7);
select is(pg_temp.dates(7) || ' ' || pg_temp.due(7, '2027-02-15') || ' ' || pg_temp.due(7, '2027-02-16'), '2027-02-16 to 2027-03-08 target 30 from 2027-02-16 nothing Read 2 pages before suhoor', 'saved halfway: from tomorrow');

-- Into March ---------------------------------------------------------------------------------------------------------------
select pg_temp.at('2027-02-28 12:30+00');
update public.goals set created_at = '2027-02-02 08:00+00' where space_id = pg_temp.s(); update public.tasks set created_at = '2027-02-02 08:00+00' where space_id = pg_temp.s();
select pg_temp.job();
select is(pg_temp.dates(1, '2027-03-01'), '2027-02-08 to 2027-03-08 target 11 from 2027-03-01', 'it carries on into March, with a target for the 8 days that are left');
select is(pg_temp.due(1, '2027-02-28') || ' | ' || pg_temp.due(1, '2027-03-01'), 'Call my mother, Read 2 pages before suhoor, Walk daily | Read 2 pages before suhoor, Walk daily', 'no gap between the months');
select is(pg_temp.due(1, '2027-03-08') || ' | ' || pg_temp.due(1, '2027-03-09'), 'Read 2 pages before suhoor, Walk daily | Walk daily', '29 days: the last is 8 March, and their other goal goes on');
select is((select count(*)::int from generate_series('2027-02-01'::date, '2027-04-30', '1 day') d where pg_temp.due(1, d::date) like '%suhoor%'), 29, 'on exactly 29 days');
-- The 29th night: it's 30.
select pg_temp.at('2027-03-08 18:30+00');
select pg_temp.moon('2027-02-08', '2027-03-09');
select is(pg_temp.due(1, '2027-03-09') || ' | ' || pg_temp.due(1, '2027-03-10'), 'Read 2 pages before suhoor, Walk daily | Walk daily', '30 days: the last is 9 March');
select is((select count(*)::int from generate_series('2027-02-01'::date, '2027-04-30', '1 day') d where pg_temp.due(1, d::date) like '%suhoor%'), 30, 'on exactly 30 days');
select is((select ends_on::text from public.goals where owner_id = pg_temp.u(1) and month = '2027-02-01' and ramadan_year is not null), '2027-03-09', 'February''s half says so too');

-- A change approved on the last day, and one asked for after it. ---------------------------------------------------------------
select pg_temp.at('2027-03-08 09:00+00');
select pg_temp.act_as(1);
create temp table req as select public.request_action_change((select t.id from public.tasks t join public.goals g on g.id = t.goal_id where t.owner_id = pg_temp.u(1) and g.month = '2027-03-01' and t.title like 'Read%'),
  'edit', '{"title":"Read 1 page before suhoor"}', 'Two pages is too many for me now') id;
select pg_temp.as_postgres();
select throws_ok($$ select private.apply_action_change((select id from req), '2027-03-10') $$, 'P0001', 'action_gone', 'approved on the last day: said plainly');
select lives_ok($$ select private.apply_action_change((select id from req), '2027-03-09') $$, 'approved with a day left: it changes');
select is(pg_temp.due(1, '2027-03-09'), 'Read 1 page before suhoor, Walk daily', 'for that day');
delete from public.action_requests where user_id = pg_temp.u(1);
select pg_temp.at('2027-03-12 09:00+00');
select pg_temp.act_as(1);
select throws_ok($$ select public.request_action_change((select t.id from public.tasks t join public.goals g on g.id = t.goal_id where t.owner_id = pg_temp.u(1) and g.month = '2027-03-01' and t.title = 'Call my mother'), 'delete', null, 'It ended with Ramadan already') $$,
  'P0002', 'not_found', 'after it ended there''s nothing to change');
select pg_temp.as_postgres();

-- Setting everything else aside: a plan that has ended isn't in the way.
select is(private.pause_covers_all(pg_temp.s(), pg_temp.u(1), (select array_agg(series_id) from public.tasks where owner_id = pg_temp.u(1) and title = 'Walk daily'), '2027-03-15', '2027-03-20'), true, 'a pause of their other goal, after Ramadan, is a pause of all they have');
select is(private.pause_covers_all(pg_temp.s(), pg_temp.u(1), (select array_agg(series_id) from public.tasks where owner_id = pg_temp.u(1) and title = 'Walk daily'), '2027-03-05', '2027-03-20'), false, 'but not while the plan runs');

-- Into April: it doesn't. ----------------------------------------------------------------------------------------------------
select pg_temp.at('2027-03-31 12:30+01');
select pg_temp.job();
select is(pg_temp.dates(1, '2027-04-01'), null, 'no Ramadan plan in April');
select is(pg_temp.due(1, '2027-04-02') || ' | ' || pg_temp.due(2, '2027-04-02'), 'Walk daily | Walk daily', 'ordinary goals carry on');
select is(pg_temp.due(3, '2027-04-02'), 'nothing', 'somebody with only a Ramadan plan has nothing new');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(3) and dedupe_key = 'month-plan:2027-04-01'), 0, 'and isn''t told their goals carry on');
select pg_temp.at('2027-03-31 14:00+00');
select pg_temp.act_as(3);
select public.confirm_month_plan(pg_temp.s(), '2027-04-01', jsonb_build_array(jsonb_build_object('goal_id', (select id from public.goals where owner_id = pg_temp.u(3) and month = '2027-03-01'), 'decision', 'keep')));
select pg_temp.as_postgres();
select is(pg_temp.dates(3, '2027-04-01'), null, 'even if they say "keep"');

-- Nobody else is touched -------------------------------------------------------------------------------------------------------
-- The same month, carried by today's function and by the one before this change, for people with no Ramadan plan.
do $$ declare def text := pg_get_functiondef('private.carry_goals(uuid,uuid,date,date,date)'::regprocedure); added text := ' and (g.ends_on is null or g.ends_on >= p_start)'; begin
  if position(added in def) = 0 then raise exception 'the added words have changed'; end if;
  execute replace(replace(def, added, ''), 'private.carry_goals(', 'private.carry_goals_before(');
end $$;
insert into public.goals (space_id, owner_id, month, pillar, title, why, target_value, target_unit, position, dropped_from, created_at)
select pg_temp.s(), pg_temp.u(n), '2027-05-01', (array['faith', 'health', 'work', 'learning'])[1 + (n + k) % 4]::public.pillar, 'Goal ' || k, nullif('Why ' || k, 'Why 2'), 10 * k, 'times', k,
       case when k = 4 then date '2027-05-20' end, '2027-05-01 09:00+00'
  from generate_series(10, 28) n, generate_series(1, 4) k;
insert into public.tasks (space_id, owner_id, goal_id, title, schedule, days, anchor, at_time, must, amount, target, excused, effective_from, effective_to, created_at)
select g.space_id, g.owner_id, g.id, 'Action ' || a, (array['daily', 'weekdays', 'days'])[a]::public.task_schedule, case when a = 3 then '{1,4}'::smallint[] end,
       case when a = 1 then 'at_time' else 'after_fajr' end::public.time_anchor, case when a = 1 then time '05:15' end, a = 2, a * 2, nullif('T' || a, 'T3'), a = 3, date '2027-05-01' + a,
       case when a = 2 and g.position = 2 then date '2027-05-15' when a = 3 and g.position = 1 then date '2027-05-31' end, '2027-05-01 09:00+00'
  from public.goals g, generate_series(1, 3) a where g.month = '2027-05-01' and g.space_id = pg_temp.s();
create function pg_temp.carried(p_fn text) returns jsonb language plpgsql as $$
declare v jsonb; v_n int := 0; n int; c int; begin
  begin
    for n in 10..28 loop execute format('select private.%I($1, $2, $3, $4, $4)', p_fn) into c using pg_temp.s(), pg_temp.u(n), date '2027-05-01', date '2027-06-01'; v_n := v_n + c; end loop;
    select jsonb_build_object('carried', v_n,
      'goals', (select jsonb_agg(to_jsonb(g) - 'id' - 'created_at' - 'updated_at' order by g.owner_id, g.month, g.position) from public.goals g where g.space_id = pg_temp.s() and g.month >= '2027-05-01'),
      'tasks', (select jsonb_agg(to_jsonb(t) - 'id' - 'goal_id' - 'created_at' || jsonb_build_object('g', g.month, 'p', g.position) order by g.owner_id, g.month, g.position, t.title) from public.tasks t join public.goals g on g.id = t.goal_id where g.space_id = pg_temp.s() and g.month >= '2027-05-01'),
      'plans', (select jsonb_agg(to_jsonb(m) order by m.user_id) from private.month_plans m where m.space_id = pg_temp.s() and m.month = '2027-06-01')) into v;
    raise exception 'undo';
  exception when others then if sqlerrm <> 'undo' then raise; end if; end;
  return v;
end $$;
select is((pg_temp.carried('carry_goals') ->> 'carried')::int, 57, 'setup: 19 people, three goals each');
select is(pg_temp.carried('carry_goals'), pg_temp.carried('carry_goals_before'), 'every goal and action is the same as before this change');
select is((select count(*)::int from jsonb_array_elements(pg_temp.carried('carry_goals') -> 'goals') x where x ->> 'ramadan_year' is not null), 0, 'and none became a Ramadan plan');
-- With no dates for the year at all.
delete from private.ramadan_periods;
select is(pg_temp.carried('carry_goals'), pg_temp.carried('carry_goals_before'), 'with no Ramadan in the table, the month carries exactly as before');
select is(pg_temp.offered('2027-02-02 08:00+00'), null, 'and there''s nothing to plan');
select throws_ok($$ select pg_temp.save(8) $$, '22023', 'no_ramadan', 'or to save');

select * from finish();
rollback;
