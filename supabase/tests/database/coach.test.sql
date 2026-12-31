-- COACH: "Plan with me". Off by default, adults who agreed only, own rows only, a budget that can't be passed, and Stop deletes.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select no_plan();

insert into auth.users (id, email) values
  ('c0ac0000-0000-4000-8000-0000000000e1', 'coach-a@example.test'),
  ('c0ac0000-0000-4000-8000-0000000000e2', 'coach-b@example.test'),
  ('c0ac0000-0000-4000-8000-0000000000e3', 'coach-owner@example.test'),
  ('c0ac0000-0000-4000-8000-0000000000e4', 'coach-elsewhere@example.test');
insert into public.spaces (id, slug, name) values
  ('c0ac0000-0000-4000-8000-0000000000a1', 'coach-one', 'One'), ('c0ac0000-0000-4000-8000-0000000000a2', 'coach-two', 'Two');
insert into public.space_settings (space_id) values ('c0ac0000-0000-4000-8000-0000000000a1'), ('c0ac0000-0000-4000-8000-0000000000a2');
insert into public.memberships (space_id, user_id, role) values
  ('c0ac0000-0000-4000-8000-0000000000a1', 'c0ac0000-0000-4000-8000-0000000000e1', 'member'),
  ('c0ac0000-0000-4000-8000-0000000000a1', 'c0ac0000-0000-4000-8000-0000000000e2', 'member'),
  ('c0ac0000-0000-4000-8000-0000000000a1', 'c0ac0000-0000-4000-8000-0000000000e3', 'owner'),
  ('c0ac0000-0000-4000-8000-0000000000a2', 'c0ac0000-0000-4000-8000-0000000000e4', 'member');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('c0ac0000-0000-4000-8000-0000000000b1', 'c0ac0000-0000-4000-8000-0000000000a1', 'c0ac0000-0000-4000-8000-0000000000e1', date_trunc('month', now())::date, 'health', 'Walk every day', 30, 'days'),
  ('c0ac0000-0000-4000-8000-0000000000b2', 'c0ac0000-0000-4000-8000-0000000000a1', 'c0ac0000-0000-4000-8000-0000000000e2', date_trunc('month', now())::date, 'work', 'B private goal', 30, 'days');

-- Two actions of A's that count, and four that don't: a prayer, a one-day action, one that has ended, and another member's.
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from, effective_to, builtin, one_off, amount)
select gen_random_uuid(), 'c0ac0000-0000-4000-8000-0000000000a1', ('c0ac0000-0000-4000-8000-0000000000e' || u)::uuid, g::uuid, t, private.member_today(('c0ac0000-0000-4000-8000-0000000000e' || u)::uuid) - 9, ends, b, o, 1
  from (values ('1', 'c0ac0000-0000-4000-8000-0000000000b1', 'Walk', null::date, null, false), ('1', 'c0ac0000-0000-4000-8000-0000000000b1', 'Stretch', null, null, false),
               ('1', null, 'Fajr', null, 'fajr', false), ('1', 'c0ac0000-0000-4000-8000-0000000000b1', 'Ended', private.member_today('c0ac0000-0000-4000-8000-0000000000e1') - 1, null, false),
               ('2', 'c0ac0000-0000-4000-8000-0000000000b2', 'Of B', null, null, false)) x (u, g, t, ends, b, o);
insert into public.tasks (space_id, owner_id, title, effective_from, effective_to, one_off, amount)
select 'c0ac0000-0000-4000-8000-0000000000a1', 'c0ac0000-0000-4000-8000-0000000000e1', 'Only today', d, d, true, 1 from private.member_today('c0ac0000-0000-4000-8000-0000000000e1') d;

create function pg_temp.act_as(p text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end $$;
create function pg_temp.as_worker() returns void language plpgsql as $$ begin
  execute 'reset role'; perform set_config('request.jwt.claims', '', true); execute 'set local role service_role'; end $$;
create function pg_temp.as_postgres() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
-- One message from a member, as the Worker sends it. u: '1' member A, '2' member B, '4' the other group's member.
create function pg_temp.send(u text, p_turn text, p_session uuid default null, p_text text default 'I want to read more', p_goals uuid[] default '{}', p_reserve bigint default 100000, p_space text default '1')
returns jsonb language sql as $$
  select public.coach_turn_begin(('c0ac0000-0000-4000-8000-0000000000e' || u)::uuid, ('c0ac0000-0000-4000-8000-0000000000a' || p_space)::uuid, p_session,
    ('c0ac0000-0000-4000-9000-00000000' || p_turn)::uuid, date_trunc('month', now() at time zone 'Africa/Lagos')::date, '{Study}', p_goals, p_text, 'pretend', p_reserve) $$;
create function pg_temp.answer(p jsonb, p_turn text, p_reply jsonb default '{"kind":"ask","say":"When are you free?","choices":[]}', p_cost bigint default 5000)
returns jsonb language sql as $$
  select public.coach_turn_end((p ->> 'call')::uuid, ('c0ac0000-0000-4000-9000-00000000' || p_turn)::uuid, p_reply, p_cost, case when p_reply is null then 'failed' else 'ok' end) $$;
create temporary table kept (name text primary key, v jsonb);
grant all on kept to authenticated, service_role;

-- Off by default --------------------------------------------------------------------------------------------------------
-- This runs on copies of staging and production too, where somebody may have opened it, a walk may be using it, and calls are
-- counted for good. So: what the update sets by itself is read from the columns, and then the test starts from nothing.
-- The calls can be turned off by themselves (coach.md, Stop it) with the flag left on, so calls being off doesn't mean nobody opened it.
select ok((select not f.enabled or s.calls_on or exists (select 1 from private.coach_people) or exists (select 1 from private.coach_calls) or exists (select 1 from public.coach_consents)
             from public.platform_flags f, private.coach_settings s where f.key = 'coach'), 'the flag is off by default: on only where somebody has opened it');
select is((select column_default from information_schema.columns where table_schema = 'private' and table_name = 'coach_settings' and column_name = 'calls_on'), 'false', 'and so is the switch for calls');
select is((select string_agg(split_part(column_default, '::', 1), ' ' order by column_name) from information_schema.columns
            where table_schema = 'private' and table_name = 'coach_settings' and column_name in ('budget_micros', 'budget_period', 'max_members')), '15000000 ''ever'' 35', 'testing: $15 in all, and 35 members');
delete from public.coach_sessions;
delete from public.coach_consents;
delete from private.coach_people;
delete from private.coach_calls;
update private.coach_settings set calls_on = default, budget_micros = default, budget_period = default, max_members = default;
update public.platform_flags set enabled = false where key in ('coach', 'coach_report');
select throws_ok('update private.coach_settings set budget_micros = 85000001', '23514', null, 'nobody can set more than $85');
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e1');
select is(public.my_coach(), '{"open":false,"shut":false,"agreed":null,"full":false,"session":null}'::jsonb, 'a member is told it is closed');
select throws_ok($$ select public.coach_agree('2026-12-28', true) $$, '22023', 'closed', 'and cannot agree to something closed');
select pg_temp.as_worker();
select is(pg_temp.send('1', '0001') ->> 'error', 'closed', 'no call while the flag is off');

select pg_temp.as_postgres();
update public.platform_flags set enabled = true where key = 'coach';
update private.coach_settings set calls_on = true;

-- The list: the flag alone opens it to nobody ----------------------------------------------------------------------------
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e1');
select is(public.my_coach(), '{"open":false,"shut":false,"agreed":null,"full":false,"session":null}'::jsonb, 'flag and calls on, nobody on the list: closed for everyone');
select pg_temp.as_postgres();
insert into private.coach_people (user_id) values ('c0ac0000-0000-4000-8000-0000000000e1');
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e1');
select is(public.my_coach() ->> 'open', 'true', 'on the list: open');
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e2');
select is(public.my_coach(), '{"open":false,"shut":false,"agreed":null,"full":false,"session":null}'::jsonb, 'not on the list: the same answer as when it''s off');
select throws_ok($$ select public.coach_agree('2026-12-28', true) $$, '22023', 'closed', 'not on the list: can''t agree');
select pg_temp.as_postgres();
insert into public.coach_consents (user_id, version, adult) values ('c0ac0000-0000-4000-8000-0000000000e2', '2026-12-28', true);
select pg_temp.as_worker();
select is(pg_temp.send('2', '0099'), '{"error":"closed"}'::jsonb, 'not on the list: no turn, even with an agreement');
select pg_temp.as_postgres();
select is((select count(*)::int from private.coach_calls) + (select count(*)::int from public.coach_turns), 0, 'and nothing was set aside or kept');
delete from public.coach_consents where user_id = 'c0ac0000-0000-4000-8000-0000000000e2';
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e3');
select throws_ok($$ select * from private.coach_people $$, '42501', null, 'the group''s owner can''t read the list through the app');
select throws_ok($$ insert into private.coach_people (user_id) values ('c0ac0000-0000-4000-8000-0000000000e3') $$, '42501', null, 'or add themselves');
select pg_temp.as_worker();
select throws_ok($$ select * from private.coach_people $$, '42501', null, 'nor can the Worker''s key read it');
select throws_ok($$ insert into private.coach_people (user_id) values ('c0ac0000-0000-4000-8000-0000000000e3') $$, '42501', null, 'or add anyone');
select pg_temp.as_postgres();
insert into private.coach_people (user_id) values ('c0ac0000-0000-4000-8000-0000000000e2'), ('c0ac0000-0000-4000-8000-0000000000e3'), ('c0ac0000-0000-4000-8000-0000000000e4');
update private.coach_settings set calls_on = false;

-- Agreeing --------------------------------------------------------------------------------------------------------------
select pg_temp.as_worker();
select is(pg_temp.send('1', '0001') ->> 'error', 'not_agreed', 'no call before they agree');
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.coach_agree('2026-12-28', false) $$, '22023', 'adults_only', '18 or older, or no');
select throws_ok($$ select public.coach_agree('2026-12-28', null) $$, '22023', 'adults_only', 'no answer is a no');
select throws_ok($$ select public.coach_agree('2026-01-01', true) $$, '22023', 'old_version', 'only the words of today');
select lives_ok($$ select public.coach_agree('2026-12-28', true) $$, 'an adult agrees');
select lives_ok($$ select public.coach_agree('2026-12-28', true) $$, 'agreeing twice is agreeing once');
select is((select count(*)::int from public.coach_consents), 1, 'one agreement is kept');
select is(public.my_coach() ->> 'agreed', '2026-12-28', 'with its version');
select throws_ok($$ insert into public.coach_consents (user_id, version, adult) values ('c0ac0000-0000-4000-8000-0000000000e1', 'x', true) $$, '42501', null, 'members can''t write agreements themselves');

-- One switch stops every call ---------------------------------------------------------------------------------------------
select pg_temp.as_worker();
select is(pg_temp.send('1', '0001') ->> 'error', 'closed', 'no call while the switch is off');
select pg_temp.as_postgres();
select is((select count(*)::int from private.coach_calls), 0, 'nothing has been set aside so far');
update private.coach_settings set calls_on = true;

-- A turn ------------------------------------------------------------------------------------------------------------------
select pg_temp.as_worker();
insert into kept select 'one', pg_temp.send('1', '0001', null, 'I want to read more', '{c0ac0000-0000-4000-8000-0000000000b1,c0ac0000-0000-4000-8000-0000000000b2}');
select ok((select v ? 'call' from kept where name = 'one'), 'now a call may be made');
-- COACH-FULL-BOX: the app and the Worker hold a message to 1,000 characters because the database takes no more.
select throws_ok($$ select pg_temp.send('2', '0901', null, repeat('x', 1001)) $$, '22023', 'bad_request', '1,001 characters are refused');
select ok(exists (select 1 from pg_constraint where conrelid = 'public.coach_turns'::regclass and pg_get_constraintdef(oid) like '%char_length(said) <= 1000%'), 'and 1,000 are kept');
select is((select v -> 'goals' from kept where name = 'one'), '["Walk every day"]'::jsonb, 'with the titles of their own goals only, never another member''s');
select is((select v ->> 'turns_left' from kept where name = 'one'), '7', 'seven answers left after it');
select is((select array_agg(k order by k) from kept, jsonb_object_keys(v) k where name = 'one'), '{actions,areas,before,call,goals,session_id,turns_left}'::text[], 'and nothing else about them');
select is((select v ->> 'actions' from kept where name = 'one'), '2', 'how many actions they have: no prayers, one-day or ended ones, and nobody else''s');
select is(pg_temp.send('1', '0001') ->> 'error', 'slow', 'the same message while it is being answered: wait');
select is(pg_temp.send('1', '0002', (select (v ->> 'session_id')::uuid from kept where name = 'one')) ->> 'error', 'slow', 'a second message at the same time: wait');
select pg_temp.as_postgres();
select is((select sum(coalesce(cost_micros, reserved_micros))::int from private.coach_calls), 100000, 'the most it could cost is set aside');
select pg_temp.as_worker();
select is(pg_temp.answer((select v from kept where name = 'one'), '0001') ->> 'turns_left', '7', 'the answer is kept');
select throws_ok($$ select pg_temp.answer((select v from kept where name = 'one'), '0001') $$, '22023', 'no_such_call', 'a call is settled once');
select pg_temp.as_postgres();
select is((select sum(coalesce(cost_micros, reserved_micros))::int from private.coach_calls), 5000, 'the real cost takes its place');
select pg_temp.as_worker();
select is(pg_temp.send('1', '0001') -> 'reply' ->> 'say', 'When are you free?', 'sending it again gives the same answer');
select pg_temp.as_postgres();
select is((select count(*)::int from private.coach_calls), 1, 'and uses nothing more');

-- Failing ------------------------------------------------------------------------------------------------------------------
select pg_temp.as_worker();
insert into kept select 'bad', pg_temp.send('1', '0002', (select (v ->> 'session_id')::uuid from kept where name = 'one'));
select is(jsonb_array_length((select v -> 'before' from kept where name = 'bad')), 1, 'the model is given what was said before');
select is(pg_temp.answer((select v from kept where name = 'bad'), '0002', null, null), '{}'::jsonb, 'a call that failed, cost unknown');
select pg_temp.as_postgres();
select is((select sum(coalesce(cost_micros, reserved_micros))::int from private.coach_calls), 105000, 'what was set aside stays counted');
select is((select count(*)::int from public.coach_turns), 1, 'the message is not counted against the member');

-- Somebody else ----------------------------------------------------------------------------------------------------------
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e2');
select public.coach_agree('2026-12-28', true);
select is((select count(*)::int from public.coach_sessions) + (select count(*)::int from public.coach_turns), 0, 'another member sees none of it');
select is(public.my_coach() -> 'session', 'null'::jsonb, 'nor in their own coach');
select lives_ok($$ select public.coach_finish((select (v ->> 'session_id')::uuid from kept where name = 'one'), false) $$, 'putting away somebody else''s chat…');
select pg_temp.as_postgres();
select is((select state from public.coach_sessions where id = (select (v ->> 'session_id')::uuid from kept where name = 'one')), 'open', '…does nothing');
select pg_temp.as_worker();
select is(pg_temp.send('2', '0003', (select (v ->> 'session_id')::uuid from kept where name = 'one')), '{"error":"ended"}'::jsonb, 'another member''s chat id gets nothing');
select is(pg_temp.send('2', '0001'), '{"error":"ended"}'::jsonb, 'nor does another member''s message id');
select is(pg_temp.send('4', '0004') ->> 'error', 'closed', 'someone outside the group gets nothing');
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e3');
select is((select count(*)::int from public.coach_sessions) + (select count(*)::int from public.coach_turns) + (select count(*)::int from public.coach_consents), 0, 'the group''s owner can''t read chats or agreements');
select throws_ok($$ select pg_temp.send('1', '0005') $$, '42501', null, 'and can''t start a call for anyone');
select throws_ok($$ select public.coach_turn_end(gen_random_uuid(), gen_random_uuid(), null, null, 'ok') $$, '42501', null, 'or finish one');
select throws_ok($$ select * from private.coach_calls $$, '42501', null, 'or see the calls');
select throws_ok($$ select * from public.coach_ready() $$, '42501', null, 'or ask what only the Worker asks');
select pg_temp.as_postgres();
set local role anon;
select throws_ok($$ select public.my_coach() $$, '42501', null, 'nobody signed out gets in');
select throws_ok($$ select * from public.coach_turns $$, '42501', null, 'or reads a chat');

-- Eight answers, and no more ------------------------------------------------------------------------------------------------
select pg_temp.as_postgres();
delete from private.rate_limit_hits where rule like 'coach%';
select pg_temp.as_worker();
do $$ declare s uuid := (select (v ->> 'session_id')::uuid from kept where name = 'one'); b jsonb; begin
  for i in 2..8 loop
    if i = 6 then reset role; delete from private.rate_limit_hits where rule = 'coach_minute'; set local role service_role; end if;
    b := pg_temp.send('1', '010' || i, s); perform pg_temp.answer(b, '010' || i);
  end loop; end $$;
select is(pg_temp.send('1', '0109', (select (v ->> 'session_id')::uuid from kept where name = 'one')) ->> 'error', 'ended', 'the ninth answer isn''t taken');
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e1');
select is(public.my_coach() #>> '{session,turns_left}', '0', 'and the app says none are left');
select is(jsonb_array_length(public.my_coach() #> '{session,turns}'), 8, 'with all eight there');

-- Limits ---------------------------------------------------------------------------------------------------------------------
select pg_temp.as_postgres();
delete from private.rate_limit_hits where rule like 'coach%';
insert into private.rate_limit_hits (rule, key, window_start, hits)
  select 'coach_minute', 'c0ac0000-0000-4000-8000-0000000000e2', to_timestamp(floor(extract(epoch from now()) / 60) * 60), 6;
select pg_temp.as_worker();
select is(pg_temp.send('2', '0201') ->> 'error', 'slow', 'six a minute');
select pg_temp.as_postgres();
delete from private.rate_limit_hits where rule like 'coach%';
insert into private.rate_limit_hits (rule, key, window_start, hits)
  select 'coach_day', 'c0ac0000-0000-4000-8000-0000000000e2', to_timestamp(floor(extract(epoch from now()) / 86400) * 86400), 30;
select pg_temp.as_worker();
select is(pg_temp.send('2', '0202') ->> 'error', 'today', 'thirty a day');
select pg_temp.as_postgres();
delete from private.rate_limit_hits where rule like 'coach%';

-- The budget ------------------------------------------------------------------------------------------------------------------
update private.coach_settings set budget_micros = (select sum(coalesce(cost_micros, reserved_micros)) from private.coach_calls) + 100000;
select pg_temp.as_worker();
select is(pg_temp.send('2', '0203', p_reserve => 100001) ->> 'error', 'resting', 'one millionth over what''s left: refused before the call');
insert into kept select 'last', pg_temp.send('2', '0204', p_reserve => 100000);
select ok((select v ? 'call' from kept where name = 'last'), 'exactly what''s left: allowed');
select is(pg_temp.send('1', '0205', p_reserve => 1) ->> 'error', 'resting', 'and then nothing, for anyone, even before that call has ended');
select pg_temp.as_postgres();
update private.coach_calls set started_at = now() - interval '2 months';
select pg_temp.as_worker();
select is(pg_temp.send('1', '0205', p_reserve => 1) ->> 'error', 'resting', 'while testing, a new month doesn''t refill it');
select pg_temp.as_postgres();
update private.coach_settings set budget_period = 'month';
select pg_temp.as_worker();
insert into kept select 'month', pg_temp.send('1', '0205', p_reserve => 1);
select ok((select v ? 'call' from kept where name = 'month'), 'when live, a new month does');
select pg_temp.as_postgres();
update private.coach_settings set budget_micros = 15000000;

-- Stopping while it is answering, and what's left behind ------------------------------------------------------------------------
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e2');
select lives_ok('select public.coach_stop()', 'one tap stops it');
select is(public.coach_stop(), false, 'a second tap, when the answer to the first was lost, ends the same way');
select is((select count(*)::int from public.coach_sessions) + (select count(*)::int from public.coach_turns), 0, 'their chats are gone at once');
select is((select count(*)::int from public.coach_consents where stopped_at is not null and version = '2026-12-28'), 1, 'only the version and the two dates stay');
select is(public.my_coach() ->> 'agreed', null, 'and they would have to agree again');
select pg_temp.as_worker();
select is(pg_temp.answer((select v from kept where name = 'last'), '0204'), '{"error":"ended"}'::jsonb, 'an answer that comes after is thrown away');
select is(pg_temp.send('2', '0206') ->> 'error', 'not_agreed', 'and nothing more is sent');
select pg_temp.as_postgres();
select is((select count(*)::int from public.coach_turns where user_id = 'c0ac0000-0000-4000-8000-0000000000e2'), 0, 'nothing of theirs came back');
select is((select count(*)::int from information_schema.columns where table_schema = 'private' and table_name = 'coach_calls' and column_name ~ 'user|session|turn|said|text|reply'), 0, 'the record of calls can''t say whose it was or what was said');

-- Stop still works when the coach is closed.
update public.platform_flags set enabled = false where key = 'coach';
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e1');
select is(public.my_coach() ->> 'open' || ' ' || (public.my_coach() ->> 'agreed'), 'false 2026-12-28', 'closed: Settings still knows they agreed');
select is(jsonb_array_length(public.export_my_data() -> 'coach_turns') > 0 and jsonb_array_length(public.export_my_data() -> 'coach_consents') = 1
          and jsonb_array_length(public.export_my_data() -> 'coach_sessions') > 0, true, 'Download my data has their chats and agreement');
select pg_temp.as_postgres();
update public.platform_flags set enabled = true where key = 'coach';

-- Taken off the list after they agreed: nothing more is sent, and they can still stop and delete.
delete from private.coach_people where user_id = 'c0ac0000-0000-4000-8000-0000000000e1';
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e1');
select is(public.my_coach() ->> 'open' || ' ' || (public.my_coach() ->> 'agreed'), 'false 2026-12-28', 'taken off the list: closed, and Settings still offers to stop');
select pg_temp.as_worker();
select is(pg_temp.send('1', '0098') ->> 'error', 'closed', 'and nothing more is sent');
select pg_temp.as_postgres();
insert into private.coach_people (user_id) values ('c0ac0000-0000-4000-8000-0000000000e1');

-- Distress: the words aren't kept, and the chat is over ----------------------------------------------------------------------------
select pg_temp.as_worker();
select is(pg_temp.answer((select v from kept where name = 'month'), '0205', '{"kind":"distress"}') ->> 'turns_left', '7', 'the coach heard distress');
select pg_temp.as_postgres();
select is((select said from public.coach_turns where id = 'c0ac0000-0000-4000-9000-000000000205'), '', 'what they wrote isn''t kept');
select is((select state from public.coach_sessions where id = (select (v ->> 'session_id')::uuid from kept where name = 'month')), 'ended', 'the chat is over');
select pg_temp.as_worker();
select is(pg_temp.send('1', '0205') #>> '{reply,kind}', 'distress', 'if their phone lost the answer, they still get it');

-- Under 18 ---------------------------------------------------------------------------------------------------------------------
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e2');
select lives_ok($$ select public.coach_agree('2026-12-28', true) $$, 'B agrees');
select pg_temp.as_worker();
insert into kept select 'young', pg_temp.send('2', '0251', null, 'After school I am in class');
select is(pg_temp.answer((select v from kept where name = 'young'), '0251', '{"kind":"minor"}') ->> 'turns_left', '0', 'the coach heard that they are under 18');
select pg_temp.as_postgres();
select is((select count(*)::int from public.coach_sessions where user_id = 'c0ac0000-0000-4000-8000-0000000000e2')
        + (select count(*)::int from public.coach_consents where user_id = 'c0ac0000-0000-4000-8000-0000000000e2' and stopped_at is null), 0, 'their chats and their agreement go');
select isnt((select count(*)::int from public.coach_sessions where user_id = 'c0ac0000-0000-4000-8000-0000000000e1'), 0, 'and nobody else''s');
select pg_temp.as_worker();
select is(pg_temp.send('2', '0252') ->> 'error', 'not_agreed', 'nothing more can be sent');
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e2');
select is(public.coach_stop(true), false, 'the app stopping it as well doesn''t count twice');
select is(public.my_coach() ->> 'open', 'true', 'our mistake? they can agree again');
select public.coach_agree('2026-12-28', true);
select is(public.coach_stop(true), true, 'said a second time: closed for them');
select is(public.my_coach() - 'session', '{"open": false, "shut": true, "agreed": null, "full": false}'::jsonb, 'they''re told so');
select throws_ok($$ select public.coach_agree('2026-12-28', true) $$, '22023', 'closed', 'and can''t agree again');
select pg_temp.as_postgres();
update public.coach_consents set young = false where user_id = 'c0ac0000-0000-4000-8000-0000000000e2';
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e2');
select is(public.my_coach() ->> 'open', 'true', 'until somebody has checked');

-- The size of the group ----------------------------------------------------------------------------------------------------------
select pg_temp.as_postgres();
update private.coach_settings set max_members = 1;
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e2');
select is(public.my_coach() ->> 'full', 'true', 'full: the card doesn''t offer it');
select throws_ok($$ select public.coach_agree('2026-12-28', true) $$, '22023', 'full', 'and nobody more gets in');
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e1');
select is(public.my_coach() ->> 'full', 'false', 'those already in stay in');

-- New words: everyone agrees again ----------------------------------------------------------------------------------------------
select pg_temp.as_postgres();
update private.coach_settings set consent_version = '2027-02-01';
delete from private.rate_limit_hits where rule like 'coach%';
select pg_temp.as_worker();
select is(pg_temp.send('1', '0301') ->> 'error', 'not_agreed', 'the old agreement no longer counts');
select pg_temp.act_as('c0ac0000-0000-4000-8000-0000000000e1');
select lives_ok($$ select public.coach_agree('2027-02-01', true) $$, 'they agree to the new one, though it is full');
select pg_temp.as_worker();
select ok(pg_temp.send('1', '0301') ? 'call', 'and carry on');

-- Every night ---------------------------------------------------------------------------------------------------------------------
select pg_temp.as_postgres();
select throws_ok($$ set local role service_role; select private.coach_nightly() $$, '42501', null, 'only the database runs the cleanup');
select pg_temp.as_postgres();
update public.coach_sessions set created_at = now() - interval '29 days' where id = (select (v ->> 'session_id')::uuid from kept where name = 'one');
update public.coach_sessions set changed_at = now() - interval '25 hours' where id = (select (v ->> 'session_id')::uuid from kept where name = 'month');
select private.coach_nightly();
select is((select count(*)::int from public.coach_sessions where id = (select (v ->> 'session_id')::uuid from kept where name = 'month')), 0, 'a chat that ended in distress goes after a day');
select is((select count(*)::int from public.coach_sessions where id = (select (v ->> 'session_id')::uuid from kept where name = 'one')), 1, 'others stay…');
update public.coach_sessions set created_at = now() - interval '31 days' where id = (select (v ->> 'session_id')::uuid from kept where name = 'one');
select private.coach_nightly();
select is((select count(*)::int from public.coach_turns where session_id = (select (v ->> 'session_id')::uuid from kept where name = 'one')), 0, '…for 30 days');
select is((select ok from private.job_runs where job = 'wmt-coach-cleanup' order by id desc limit 1), true, 'and it leaves its receipt');

-- A deleted account ----------------------------------------------------------------------------------------------------------------
delete from auth.users where id = 'c0ac0000-0000-4000-8000-0000000000e1';
select is((select count(*)::int from public.coach_consents where user_id = 'c0ac0000-0000-4000-8000-0000000000e1')
        + (select count(*)::int from public.coach_sessions where user_id = 'c0ac0000-0000-4000-8000-0000000000e1')
        + (select count(*)::int from public.coach_turns where user_id = 'c0ac0000-0000-4000-8000-0000000000e1')
        + (select count(*)::int from private.coach_people where user_id = 'c0ac0000-0000-4000-8000-0000000000e1'), 0, 'takes everything of the coach with it');

select * from finish();
rollback;
