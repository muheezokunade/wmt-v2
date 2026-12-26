-- COACH-BACK: "Back on track". Off by default, at most five answers, at most one goal's name, no areas, and the member's own next day.
-- It never tells the Worker anything about how their days went.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select no_plan();

insert into auth.users (id, email) select ('c0ac3000-0000-4000-8000-0000000000e' || u)::uuid, 'back-' || u || '@example.test' from generate_series(1, 2) u;
insert into public.spaces (id, slug, name) values ('c0ac3000-0000-4000-8000-0000000000a1', 'coach-back', 'One');
insert into public.space_settings (space_id) values ('c0ac3000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, role) select 'c0ac3000-0000-4000-8000-0000000000a1', ('c0ac3000-0000-4000-8000-0000000000e' || u)::uuid, 'member' from generate_series(1, 2) u;

create function pg_temp.uid(u int) returns uuid language sql as $$ select ('c0ac3000-0000-4000-8000-0000000000e' || u)::uuid $$;
create function pg_temp.today() returns date language sql security definer as $$ select private.member_today(pg_temp.uid(1)) $$;
create function pg_temp.usual() returns int language sql security definer as $$ select max_turns - 1 from private.coach_settings $$;
create function pg_temp.act_as(u int) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(u), 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end $$;
create function pg_temp.as_worker() returns void language plpgsql as $$ begin
  execute 'reset role'; perform set_config('request.jwt.claims', '', true); execute 'set local role service_role'; end $$;
create function pg_temp.as_postgres() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;

insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, created_at)
select ('c0ac3000-0000-4000-8000-0000000000b' || n)::uuid, 'c0ac3000-0000-4000-8000-0000000000a1', pg_temp.uid(u), date_trunc('month', pg_temp.today())::date, 'learning', t, 30, 'days', now() + n * interval '1 second'
  from (values (1, 1, 'Read every day'), (2, 1, 'Walk every day'), (3, 2, 'Of the other')) x (n, u, t);

create function pg_temp.turn(n int) returns uuid language sql as $$ select ('c0ac3000-0000-4000-9000-00000000' || lpad(n::text, 4, '0'))::uuid $$;
create function pg_temp.send(p_turn int, p_back boolean default true, p_session uuid default null, p_goals uuid[] default '{}', p_for uuid default null) returns jsonb language sql as $$
  select public.coach_turn_begin(pg_temp.uid(1), 'c0ac3000-0000-4000-8000-0000000000a1', p_session, pg_temp.turn(p_turn),
    date_trunc('month', pg_temp.today())::date, '{Study}', p_goals, 'Mornings are quiet', 'pretend', 1000, p_for, p_back) $$;
create function pg_temp.answer(p jsonb, p_turn int, p_kind text default 'ask') returns jsonb language sql as $$
  select public.coach_turn_end((p ->> 'call')::uuid, pg_temp.turn(p_turn), jsonb_build_object('kind', p_kind, 'say', 'One page is enough.'), 1, 'ok') $$;
create temporary table kept (name text primary key, v jsonb);
grant all on kept to authenticated, service_role;

update public.platform_flags set enabled = true where key in ('coach', 'coach_report');
update private.coach_settings set calls_on = true;
insert into private.coach_people (user_id) select pg_temp.uid(u) from generate_series(1, 2) u;
insert into public.coach_consents (user_id, version, adult) select pg_temp.uid(u), (select consent_version from private.coach_settings), true from generate_series(1, 2) u;

-- Off by default --------------------------------------------------------------------------------------------------------
select is((select enabled from public.platform_flags where key = 'coach_back'), false, 'the flag is off by default');
select pg_temp.act_as(1);
select is(public.my_coach() ? 'back', false, 'and the app isn''t told of it');
select pg_temp.as_worker();
select is(pg_temp.send(1), '{"error":"closed"}'::jsonb, 'no such chat while it''s off');
select pg_temp.as_postgres();
select is((select count(*)::int from private.coach_calls) + (select count(*)::int from public.coach_sessions), 0, 'and nothing was set aside or kept');
select is((select count(*)::int from pg_proc where proname = 'coach_turn_begin'), 1, 'one function of that name');
select pg_temp.as_worker();
insert into kept select 'old', public.coach_turn_begin(p_user => pg_temp.uid(2), p_space => 'c0ac3000-0000-4000-8000-0000000000a1', p_session => null, p_turn => pg_temp.turn(9999), p_month => date_trunc('month', pg_temp.today())::date,
  p_areas => '{Study}', p_goals => '{}', p_said => 'Hello there', p_model => 'pretend', p_reserve => 1000);
select is((select v ? 'back' from kept where name = 'old'), false, 'the Worker that''s live, which doesn''t know of it, goes on');
select is((select (v ->> 'turns_left')::int from kept where name = 'old'), pg_temp.usual(), 'with as many answers as before');
select pg_temp.as_postgres();
update public.platform_flags set enabled = true where key = 'coach_back';

-- The chat ----------------------------------------------------------------------------------------------------------------
select pg_temp.act_as(1);
select is(public.my_coach() -> 'back', 'true'::jsonb, 'on: the app may offer it');
select throws_ok($$ select private.coach_back_open(pg_temp.uid(1)) $$, '42501', null, 'a member can''t call the check itself');
select throws_ok($$ select private.coach_most_turns('c0ac3000-0000-4000-8000-0000000000b1') $$, '42501', null, 'or the count');
select throws_ok($$ select pg_temp.send(1) $$, '42501', null, 'or start a chat without the Worker');
select pg_temp.as_worker();
select throws_ok($$ select pg_temp.send(1, true, null, '{}', 'c0ac3000-0000-4000-8000-0000000000b1') $$, '22023', null, 'never both this and new actions for a goal');
insert into kept select 'first', pg_temp.send(1, true, null, '{c0ac3000-0000-4000-8000-0000000000b2,c0ac3000-0000-4000-8000-0000000000b1}');
select is((select v ->> 'back' from kept where name = 'first'), (pg_temp.today() + 1)::text, 'the Worker gets their next day');
select is((select v -> 'goals' from kept where name = 'first'), '["Walk every day"]'::jsonb, 'one goal''s name, however many were sent');
select is((select v -> 'areas' from kept where name = 'first'), '[]'::jsonb, 'and no areas');
select is((select (v ->> 'turns_left')::int from kept where name = 'first'), 4, 'five answers at most');
select is((select array_agg(k order by k) from kept, jsonb_object_keys(v) k where name = 'first'), array['actions','areas','back','before','call','goals','session_id','turns_left'], 'and nothing about how their days went');
select is((select (pg_temp.answer(v, 1) ->> 'turns_left')::int from kept where name = 'first'), 4, 'the same count when it''s answered');
select is((pg_temp.send(1) ->> 'turns_left')::int, 4, 'and when the same message comes again');
select pg_temp.act_as(1);
select is(public.my_coach() -> 'session' -> 'back', 'true'::jsonb, 'the app knows which chat it is when they come back');
select is((public.my_coach() -> 'session' ->> 'turns_left')::int, 4, 'and how many answers are left');
select pg_temp.act_as(2);
select is((select count(*)::int from public.coach_sessions where back), 0, 'nobody else can see it');

-- Five, and no more ---------------------------------------------------------------------------------------------------------
select pg_temp.as_worker();
do $$ declare s uuid := (select (v ->> 'session_id')::uuid from kept where name = 'first'); begin
  reset role; delete from private.rate_limit_hits where rule in ('coach_minute', 'coach_day'); set local role service_role;
  for n in 2..5 loop perform pg_temp.answer(pg_temp.send(n, false, s), n, case when n = 5 then 'step' else 'ask' end); end loop; end $$;
select is(pg_temp.send(6, false, (select (v ->> 'session_id')::uuid from kept where name = 'first')), '{"error":"ended"}'::jsonb, 'a sixth isn''t answered');
select pg_temp.as_postgres();
select is((select count(*)::int from public.coach_turns where session_id = (select (v ->> 'session_id')::uuid from kept where name = 'first')), 5, 'five were kept');

-- COACH-REPORT: the step and the kind words are the coach's own, so they can be reported ------------------------------------------
select is(private.coach_report_reply(pg_temp.uid(1), 'c0ac3000-0000-4000-8000-0000000000a1', pg_temp.turn(5)) ->> 'kind', 'step', 'the step can be reported');
update public.coach_turns set reply = '{"kind":"rest","say":"I am sorry."}' where id = pg_temp.turn(5);
select is(private.coach_report_reply(pg_temp.uid(1), 'c0ac3000-0000-4000-8000-0000000000a1', pg_temp.turn(5)) ->> 'kind', 'rest', 'and so can the kind words');
select is(private.coach_report_reply(pg_temp.uid(2), 'c0ac3000-0000-4000-8000-0000000000a1', pg_temp.turn(5)), null, 'by nobody else');

-- Late at night: their own next day, not the server's ------------------------------------------------------------------------------
create function pg_temp.next_day(p_at text, p_zone text, p_turn int) returns text language plpgsql as $$
declare v jsonb; begin
  execute 'reset role';
  delete from private.rate_limit_hits where rule in ('coach_minute', 'coach_day');
  update public.profiles set time_zone = p_zone where id = pg_temp.uid(1);
  perform set_config('wmt.test_now', p_at, true);
  -- The month has to be one the member is in at that time.
  v := public.coach_turn_begin(pg_temp.uid(1), 'c0ac3000-0000-4000-8000-0000000000a1', null, pg_temp.turn(p_turn), date_trunc('month', private.member_today(pg_temp.uid(1)))::date, '{}', '{}', 'Mornings are quiet', 'pretend', 1000, null, true);
  perform set_config('wmt.test_now', '', true);
  return coalesce(v ->> 'back', v::text);
end $$;
select is(pg_temp.next_day('2027-02-10 22:30:00+00', 'Africa/Lagos', 20), '2027-02-11', '11:30 at night in Lagos: tomorrow is the 11th');
select is(pg_temp.next_day('2027-02-10 23:30:00+00', 'Africa/Lagos', 21), '2027-02-12', 'half past midnight in Lagos, still the 10th for the server: tomorrow is the 12th');
select is(pg_temp.next_day('2027-02-11 03:00:00+00', 'America/New_York', 22), '2027-02-11', '10 at night in New York, the 11th for the server: tomorrow is the 11th');
select is(pg_temp.next_day('2027-02-28 12:00:00+00', 'Africa/Lagos', 23), '2027-03-01', 'on a month''s last day it''s the 1st');

-- Turned off again ------------------------------------------------------------------------------------------------------------
select pg_temp.as_worker();
reset role; delete from private.rate_limit_hits where rule in ('coach_minute', 'coach_day'); set local role service_role;
insert into kept select 'again', pg_temp.send(30);
select pg_temp.answer(v, 30) from kept where name = 'again';
select pg_temp.as_postgres();
update public.platform_flags set enabled = false where key = 'coach_back';
select pg_temp.as_worker();
select is(pg_temp.send(31, false, (select (v ->> 'session_id')::uuid from kept where name = 'again')), '{"error":"ended"}'::jsonb, 'switched off: a chat that''s open stops too');
insert into kept select 'plain', pg_temp.send(32, false);
select is((select v ? 'back' from kept where name = 'plain'), false, 'and an ordinary chat starts');
select is((select (v ->> 'turns_left')::int from kept where name = 'plain'), pg_temp.usual(), 'with all its answers');

select * from finish();
rollback;
