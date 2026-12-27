-- COACH-CHANGE: a chat about one goal a member already has. Off by default, their own goal only, and only while a new action
-- still has a day to start on. And what the coach relies on: an action with a new name is still the same action.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select no_plan();

insert into auth.users (id, email) select ('c0ac2000-0000-4000-8000-0000000000e' || u)::uuid, 'change-' || u || '@example.test' from generate_series(1, 2) u;
insert into public.spaces (id, slug, name) values ('c0ac2000-0000-4000-8000-0000000000a1', 'coach-change', 'One'), ('c0ac2000-0000-4000-8000-0000000000a2', 'coach-change-2', 'Two');
insert into public.space_settings (space_id) values ('c0ac2000-0000-4000-8000-0000000000a1'), ('c0ac2000-0000-4000-8000-0000000000a2');
insert into public.memberships (space_id, user_id, role) values
  ('c0ac2000-0000-4000-8000-0000000000a1', 'c0ac2000-0000-4000-8000-0000000000e1', 'member'), ('c0ac2000-0000-4000-8000-0000000000a2', 'c0ac2000-0000-4000-8000-0000000000e1', 'member'),
  ('c0ac2000-0000-4000-8000-0000000000a1', 'c0ac2000-0000-4000-8000-0000000000e2', 'member');

create function pg_temp.uid(u int) returns uuid language sql as $$ select ('c0ac2000-0000-4000-8000-0000000000e' || u)::uuid $$;
create function pg_temp.today() returns date language sql security definer as $$ select private.member_today(pg_temp.uid(1)) $$;
create function pg_temp.next_month() returns date language sql as $$ select (date_trunc('month', pg_temp.today()) + interval '1 month')::date $$;
create function pg_temp.act_as(u int) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(u), 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end $$;
create function pg_temp.as_worker() returns void language plpgsql as $$ begin
  execute 'reset role'; perform set_config('request.jwt.claims', '', true); execute 'set local role service_role'; end $$;
create function pg_temp.as_postgres() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;

-- b1: next month's, so it has days left whatever day this runs on. b2: somebody else's. b3: dropped. b4: over. b5: their own, in another group.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, dropped_from)
select ('c0ac2000-0000-4000-8000-0000000000b' || n)::uuid, ('c0ac2000-0000-4000-8000-0000000000a' || a)::uuid, pg_temp.uid(u), m, 'learning', t, 30, 'days', d
  from (values (1, 1, 1, pg_temp.next_month(), 'Read every day', null::date), (2, 1, 2, pg_temp.next_month(), 'Of the other', null), (3, 1, 1, pg_temp.next_month(), 'Dropped', pg_temp.today()),
               (4, 1, 1, (date_trunc('month', pg_temp.today()) - interval '1 month')::date, 'Over', null), (5, 2, 1, pg_temp.next_month(), 'Elsewhere', null)) x (n, a, u, m, t, d);

create function pg_temp.send(p_turn int, p_goal int default null, p_session uuid default null, p_month date default null) returns jsonb language sql as $$
  select public.coach_turn_begin(pg_temp.uid(1), 'c0ac2000-0000-4000-8000-0000000000a1', p_session, ('c0ac2000-0000-4000-9000-00000000' || lpad(p_turn::text, 4, '0'))::uuid,
    coalesce(p_month, date_trunc('month', pg_temp.today())::date), '{Study}', '{}', 'It is too much on weekdays', 'pretend', 1000, ('c0ac2000-0000-4000-8000-0000000000b' || p_goal)::uuid) $$;
create function pg_temp.answer(p jsonb, p_turn int) returns jsonb language sql as $$
  select public.coach_turn_end((p ->> 'call')::uuid, ('c0ac2000-0000-4000-9000-00000000' || lpad(p_turn::text, 4, '0'))::uuid, '{"kind":"ask","say":"When are you free?","choices":[]}', 1, 'ok') $$;
create temporary table kept (name text primary key, v jsonb);
grant all on kept to authenticated, service_role;

update public.platform_flags set enabled = true where key = 'coach';
update private.coach_settings set calls_on = true;
insert into private.coach_people (user_id) select pg_temp.uid(u) from generate_series(1, 2) u;
insert into public.coach_consents (user_id, version, adult) select pg_temp.uid(u), (select consent_version from private.coach_settings), true from generate_series(1, 2) u;

-- Off by default --------------------------------------------------------------------------------------------------------
select is((select enabled from public.platform_flags where key = 'coach_change'), false, 'the flag is off by default');
select pg_temp.act_as(1);
select is(public.my_coach() ? 'change', false, 'and the app isn''t told of it');
select pg_temp.as_worker();
select is(pg_temp.send(1, 1), '{"error":"goal_gone"}'::jsonb, 'no chat about a goal while it''s off');
select pg_temp.as_postgres();
select is((select count(*)::int from private.coach_calls) + (select count(*)::int from public.coach_sessions), 0, 'and nothing was set aside or kept');
select is((select count(*)::int from pg_proc where proname = 'coach_turn_begin'), 1, 'one function of that name');
select pg_temp.as_worker();
select is((public.coach_turn_begin(p_user => pg_temp.uid(2), p_space => 'c0ac2000-0000-4000-8000-0000000000a1', p_session => null, p_turn => 'c0ac2000-0000-4000-9000-000000009999', p_month => date_trunc('month', pg_temp.today())::date,
  p_areas => '{Study}', p_goals => '{}', p_said => 'Hello there', p_model => 'pretend', p_reserve => 1000)) ? 'change', false, 'the Worker that''s live, which doesn''t know of it, goes on');
select pg_temp.as_postgres();
update public.platform_flags set enabled = true where key = 'coach_change';

-- Their own goal, still going ---------------------------------------------------------------------------------------------
select pg_temp.act_as(1);
select is(public.my_coach() -> 'change', 'true'::jsonb, 'on: the app may offer it');
select throws_ok($$ select private.coach_change_goal(pg_temp.uid(1), 'c0ac2000-0000-4000-8000-0000000000a1', 'c0ac2000-0000-4000-8000-0000000000b1') $$, '42501', null, 'a member can''t call the check itself');
select pg_temp.as_worker();
select is(pg_temp.send(2, 2), '{"error":"goal_gone"}'::jsonb, 'not somebody else''s goal');
select is(pg_temp.send(2, 3), '{"error":"goal_gone"}'::jsonb, 'not a dropped one');
select is(pg_temp.send(2, 4), '{"error":"goal_gone"}'::jsonb, 'not one from a month that has ended');
select is(pg_temp.send(2, 5), '{"error":"goal_gone"}'::jsonb, 'not one from another group');
insert into kept select 'first', pg_temp.send(2, 1);
select is((select v -> 'change' from kept where name = 'first'), 'true'::jsonb, 'theirs: a chat about it');
select is((select v -> 'goals' from kept where name = 'first'), '["Read every day"]'::jsonb, 'with its title');
select is((select v -> 'areas' from kept where name = 'first'), '[]'::jsonb, 'and no areas');
select is((select array_agg(k order by k) from kept, jsonb_object_keys(v) k where name = 'first'), array['actions','areas','before','call','change','goals','session_id','turns_left'], 'and nothing more than any other chat gives');
select pg_temp.answer(v, 2) from kept where name = 'first';
select pg_temp.as_postgres();
select is((select month from public.coach_sessions where user_id = pg_temp.uid(1)), pg_temp.next_month(), 'its month is the goal''s, whatever the app says');
select pg_temp.act_as(1);
select is(public.my_coach() -> 'session' ->> 'goal', 'c0ac2000-0000-4000-8000-0000000000b1', 'the app knows which goal it''s about when they come back');
select pg_temp.act_as(2);
select is((select count(*)::int from public.coach_sessions where for_goal is not null), 0, 'nobody else can see that');

-- One goal a chat, from start to end ----------------------------------------------------------------------------------------
select pg_temp.as_worker();
insert into kept select 'second', pg_temp.send(3, 2, (select (v ->> 'session_id')::uuid from kept where name = 'first'));
select is((select v -> 'goals' from kept where name = 'second'), '["Read every day"]'::jsonb, 'a chat stays about its own goal, whatever is sent later');
select pg_temp.answer(v, 3) from kept where name = 'second';
select pg_temp.as_postgres();
update public.goals set dropped_from = pg_temp.today() where id = 'c0ac2000-0000-4000-8000-0000000000b1';
select pg_temp.as_worker();
select is(pg_temp.send(4, null, (select (v ->> 'session_id')::uuid from kept where name = 'first')), '{"error":"ended"}'::jsonb, 'the goal was dropped: so is the chat');
select pg_temp.as_postgres();
update public.goals set dropped_from = null where id = 'c0ac2000-0000-4000-8000-0000000000b1';
update public.platform_flags set enabled = false where key = 'coach_change';
select pg_temp.as_worker();
select is(pg_temp.send(4, null, (select (v ->> 'session_id')::uuid from kept where name = 'first')), '{"error":"ended"}'::jsonb, 'switched off: a chat that''s open stops too');
select is(pg_temp.send(5) ->> 'error', null, 'and an ordinary chat starts');
select pg_temp.as_postgres();
select is((select count(*)::int from public.coach_sessions where user_id = pg_temp.uid(1) and state = 'open'), 1, 'one open chat at a time');

delete from public.goals where id = 'c0ac2000-0000-4000-8000-0000000000b1';
select is((select count(*)::int from public.coach_sessions where user_id = pg_temp.uid(1) and for_goal is not null), 0, 'a deleted goal takes its chat with it');

select * from finish();
rollback;
