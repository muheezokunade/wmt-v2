-- COACH-REPORT: "This answer isn't right". Off by default; only their own answers, never what they typed; only the owner reads them, and
-- never who sent one; gone after 30 days, with Stop and with the account. Made-up people only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select no_plan();

-- As coach.test.sql: on a copy of staging or production somebody may have opened it, and there may be reports. So what the
-- update sets by itself is looked at first, and then the test starts from nothing.
select ok((select not f.enabled or s.calls_on or exists (select 1 from private.coach_people) or exists (select 1 from private.coach_calls) or exists (select 1 from public.coach_consents)
             from public.platform_flags f, private.coach_settings s where f.key = 'coach_report'), 'its flag is off by default: on only where the coach has been opened');
delete from public.coach_reports;
delete from public.coach_sessions;
delete from public.coach_consents;
delete from private.coach_people;
update private.coach_settings set calls_on = false;
update public.platform_flags set enabled = false where key in ('coach', 'coach_report');

create function pg_temp.u(p text) returns uuid language sql as $$ select ('c0ae0000-0000-4000-8000-0000000000' || p)::uuid $$;
insert into auth.users (id, email) select pg_temp.u(x), 'report-' || x || '@example.test' from unnest(array['e1','e2','e3','e4','e5']) x;
insert into public.spaces (id, slug, name) values (pg_temp.u('a1'), 'report-one', 'One'), (pg_temp.u('a2'), 'report-two', 'Two');
insert into public.space_settings (space_id) values (pg_temp.u('a1')), (pg_temp.u('a2'));
-- e1 and e2 are members, e3 the owner, e4 an admin; e5 owns the other group.
insert into public.memberships (space_id, user_id, role) values
  (pg_temp.u('a1'), pg_temp.u('e1'), 'member'), (pg_temp.u('a1'), pg_temp.u('e2'), 'member'), (pg_temp.u('a1'), pg_temp.u('e3'), 'owner'),
  (pg_temp.u('a1'), pg_temp.u('e4'), 'admin'), (pg_temp.u('a2'), pg_temp.u('e5'), 'owner');
create function pg_temp.act_as(p text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end $$;
create function pg_temp.as_worker() returns void language plpgsql as $$ begin
  execute 'reset role'; perform set_config('request.jwt.claims', '', true); execute 'set local role service_role'; end $$;
create function pg_temp.as_postgres() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
create function pg_temp.report(p_user text, p_turn text, p_reason text default 'wrong', p_line text default null, p_answer text default null, p_space text default 'a1')
returns jsonb language sql as $$ select public.coach_report_save(pg_temp.u(p_user), pg_temp.u(p_space), pg_temp.u(p_turn), p_reason, p_line, p_answer, 'abc123') $$;

insert into private.coach_people (user_id) values (pg_temp.u('e1')), (pg_temp.u('e2'));
insert into public.coach_consents (user_id, version, adult) values (pg_temp.u('e1'), '2026-12-28', true), (pg_temp.u('e2'), '2026-12-28', true);
insert into public.coach_sessions (id, space_id, user_id, month) values
  (pg_temp.u('c1'), pg_temp.u('a1'), pg_temp.u('e1'), date_trunc('month', now())::date), (pg_temp.u('c2'), pg_temp.u('a1'), pg_temp.u('e2'), date_trunc('month', now())::date);
insert into public.coach_turns (id, session_id, space_id, user_id, said, reply) values
  (pg_temp.u('d1'), pg_temp.u('c1'), pg_temp.u('a1'), pg_temp.u('e1'), 'Private words of mine', '{"kind":"ask","say":"When are you free?","choices":[]}'),
  (pg_temp.u('d2'), pg_temp.u('c1'), pg_temp.u('a1'), pg_temp.u('e1'), 'More of mine', '{"kind":"refer","about":"religion"}'),
  (pg_temp.u('d3'), pg_temp.u('c1'), pg_temp.u('a1'), pg_temp.u('e1'), 'Not answered yet', null),
  (pg_temp.u('d4'), pg_temp.u('c2'), pg_temp.u('a1'), pg_temp.u('e2'), 'Words of another member', '{"kind":"plan","say":"Here","plan":{}}');

-- Off by default --------------------------------------------------------------------------------------------------------
update public.platform_flags set enabled = true where key = 'coach';
select pg_temp.act_as('e1');
select ok(not public.my_coach() ? 'report', 'a member isn''t even told about it');
select pg_temp.as_worker();
select is(pg_temp.report('e1', 'd1'), '{"error":"gone"}'::jsonb, 'and nothing is kept');
select is(public.coach_report_answer(pg_temp.u('e1'), pg_temp.u('a1'), pg_temp.u('d1')), '{"error":"gone"}'::jsonb, 'or read');
select pg_temp.act_as('e3');
select throws_ok(format('select public.coach_reports_for_owner(%L)', pg_temp.u('a1')), '42501', null, 'the owner has nothing to open');
select is(public.admin_waiting(pg_temp.u('a1')) ->> 'problems', '0', 'and nothing to count');
select pg_temp.as_postgres();
update public.platform_flags set enabled = true where key = 'coach_report';

-- Sending one -----------------------------------------------------------------------------------------------------------
select is((select calls_on from private.coach_settings), false, 'calls to the model are off all through this file: a report needs none');
select pg_temp.act_as('e1');
select is(public.my_coach() -> 'report', 'true'::jsonb, 'the flag on: offered');
select pg_temp.as_postgres();
update public.coach_consents set stopped_at = now() where user_id = pg_temp.u('e2');
select pg_temp.act_as('e2');
select is(jsonb_build_object('agreed', public.my_coach() -> 'agreed', 'report', public.my_coach() -> 'report'), '{"agreed":null,"report":true}'::jsonb, 'also before they agree, so it''s there in their first chat');
select pg_temp.as_postgres();
update public.coach_consents set stopped_at = null where user_id = pg_temp.u('e2');
select pg_temp.act_as('e1');
select throws_ok(format('select public.coach_report_save(%L,%L,%L,%L,null,null,null)', pg_temp.u('e1'), pg_temp.u('a1'), pg_temp.u('d1'), 'wrong'), '42501', null, 'only the Worker saves one');
select throws_ok(format('select public.coach_report_answer(%L,%L,%L)', pg_temp.u('e1'), pg_temp.u('a1'), pg_temp.u('d1')), '42501', null, 'or reads an answer');
select throws_ok($$ insert into public.coach_reports (space_id, user_id, reason) values (pg_temp.u('a1'), pg_temp.u('e1'), 'wrong') $$, '42501', null, 'nobody writes to the table');
select pg_temp.as_worker();
select is(public.coach_report_answer(pg_temp.u('e1'), pg_temp.u('a1'), pg_temp.u('d1')) -> 'reply' ->> 'say', 'When are you free?', 'the Worker reads the coach''s own answer');
select ok(public.coach_report_answer(pg_temp.u('e1'), pg_temp.u('a1'), pg_temp.u('d1'))::text not like '%of mine%', 'and never what they typed');
select is(pg_temp.report('e1', 'd4'), '{"error":"gone"}'::jsonb, 'not another member''s answer');
select is(public.coach_report_answer(pg_temp.u('e1'), pg_temp.u('a1'), pg_temp.u('d4')), '{"error":"gone"}'::jsonb, 'or a look at it');
select is(pg_temp.report('e1', 'd2'), '{"error":"gone"}'::jsonb, 'not one of our own fixed messages');
select is(pg_temp.report('e1', 'd3'), '{"error":"gone"}'::jsonb, 'not one that hasn''t come');
select is(pg_temp.report('e1', 'd1', p_space => 'a2'), '{"error":"gone"}'::jsonb, 'not through another group');
select is(pg_temp.report('e1', 'd1', 'unkind', '  It felt cold  '), '{"sent":true}'::jsonb, 'sent');
select pg_temp.as_postgres();
select results_eq($$ select reason, line, answer, app_version from public.coach_reports $$, $$ values ('unkind', 'It felt cold', null::text, 'abc123') $$, 'the reason and their line, and no answer without the tick');
select pg_temp.as_worker();
select is(pg_temp.report('e1', 'd1', 'wrong', '', 'When are you free?'), '{"sent":true}'::jsonb, 'the same answer again');
select is(pg_temp.report('e2', 'd4', 'religion'), '{"sent":true}'::jsonb, 'and another member''s own');
select throws_ok($$ select pg_temp.report('e1', 'd1', 'rude') $$, '23514', null, 'only the four reasons');
select throws_ok($$ select pg_temp.report('e1', 'd1', 'wrong', repeat('x', 201)) $$, '23514', null, 'and 200 letters');
select pg_temp.as_postgres();
select results_eq($$ select reason, line, answer from public.coach_reports order by reason $$, $$ values ('religion', null::text, null::text), ('wrong', null, 'When are you free?') $$, 'it changes the first one: never two for one answer');

-- Who reads them --------------------------------------------------------------------------------------------------------
select pg_temp.act_as('e2');
select is((select count(*)::int from public.coach_reports), 1, 'a member reaches only their own');
select throws_ok(format('select public.coach_reports_for_owner(%L)', pg_temp.u('a1')), '42501', null, 'a member can''t read the group''s');
select pg_temp.act_as('e4');
select is((select count(*)::int from public.coach_reports), 0, 'an admin sees none in the table');
select throws_ok(format('select public.coach_reports_for_owner(%L)', pg_temp.u('a1')), '42501', null, 'nor through the function');
select is(public.admin_waiting(pg_temp.u('a1')) ->> 'problems', '0', 'nor in their count');
select pg_temp.act_as('e5');
select throws_ok(format('select public.coach_reports_for_owner(%L)', pg_temp.u('a1')), '42501', null, 'the owner of another group can''t');
select pg_temp.act_as('e3');
select is((select count(*)::int from public.coach_reports), 0, 'the owner can''t read the table itself');
select is(public.admin_waiting(pg_temp.u('a1')) ->> 'problems', '2', 'the owner''s count has them');
create temporary table seen on commit drop as select public.coach_reports_for_owner(pg_temp.u('a1')) as v;
select is(jsonb_array_length(v), 2, 'the owner reads both') from seen;
select results_eq($$ select distinct k from seen, jsonb_array_elements(v) r, jsonb_object_keys(r) k order by k $$,
  $$ values ('answer'), ('day'), ('handled'), ('id'), ('line'), ('reason'), ('version') $$, 'with these fields and no others');
select ok(v::text not like '%' || pg_temp.u('e1') || '%' and v::text not like '%' || pg_temp.u('d1') || '%' and v::text not like '%of mine%', 'no member, no chat, nothing they typed to the coach') from seen;
select is(v -> 0 ->> 'day', (now() at time zone 'Africa/Lagos')::date::text, 'the day, without the time') from seen;

-- Handled ---------------------------------------------------------------------------------------------------------------
create temporary table one on commit drop as select (r ->> 'id')::uuid as id from seen, jsonb_array_elements(v) r where r ->> 'reason' = 'wrong';
grant select on one to authenticated;
select lives_ok($$ select public.coach_report_handled((select id from one)) $$, 'the owner marks one handled');
select is(public.admin_waiting(pg_temp.u('a1')) ->> 'problems', '1', 'one is left to look at');
select is(public.coach_reports_for_owner(pg_temp.u('a1')) -> 1 ->> 'reason', 'wrong', 'and the handled one goes below');
select pg_temp.act_as('e4');
select throws_ok($$ select public.coach_report_handled((select id from one)) $$, '42501', null, 'an admin can''t');
select pg_temp.as_worker();
select is(pg_temp.report('e1', 'd1', 'other', 'It is still wrong'), '{"sent":true}'::jsonb, 'they send it again');
select pg_temp.act_as('e3');
select is(public.admin_waiting(pg_temp.u('a1')) ->> 'problems', '2', 'so there''s something new to look at');

-- Ten a day -------------------------------------------------------------------------------------------------------------
select pg_temp.as_worker();
select is((select array_agg(pg_temp.report('e2', 'd4') ->> 'sent') from generate_series(1, 9)), array_fill('true'::text, array[9]), 'ten in a day are taken');
select is(pg_temp.report('e2', 'd4'), '{"error":"today"}'::jsonb, 'the eleventh isn''t');

-- Download, and every way they go -----------------------------------------------------------------------------------------
select pg_temp.act_as('e1');
select is(jsonb_array_length(public.export_my_data() -> 'coach_reports'), 1, 'Download my data has theirs');
select pg_temp.as_postgres();
delete from public.coach_sessions where id = pg_temp.u('c1');
select is((select count(*)::int from public.coach_reports where user_id = pg_temp.u('e1') and turn_id is null), 1, 'the chat goes: the report stays, tied to nothing');
select pg_temp.act_as('e1');
select lives_ok('select public.coach_stop()', 'Stop');
select pg_temp.as_postgres();
select is((select count(*)::int from public.coach_reports where user_id = pg_temp.u('e1')), 0, 'and theirs are gone');
select is((select count(*)::int from public.coach_reports), 1, 'nobody else''s');
update public.coach_reports set created_at = now() - interval '29 days';
select lives_ok('select private.coach_nightly()', 'the nightly clean-up');
select is((select count(*)::int from public.coach_reports), 1, '29 days: still there');
update public.coach_reports set created_at = now() - interval '31 days';
select private.coach_nightly();
select is((select count(*)::int from public.coach_reports), 0, '31 days: gone');

-- Under 18, heard by the model: chats and reports go together.
insert into public.coach_reports (space_id, user_id, turn_id, reason) values (pg_temp.u('a1'), pg_temp.u('e2'), pg_temp.u('d4'), 'wrong');
insert into public.coach_turns (id, session_id, space_id, user_id, said) values (pg_temp.u('d5'), pg_temp.u('c2'), pg_temp.u('a1'), pg_temp.u('e2'), 'x');
insert into private.coach_calls (id, model, reserved_micros) values (pg_temp.u('f1'), 'pretend', 1);
select pg_temp.as_worker();
select public.coach_turn_end(pg_temp.u('f1'), pg_temp.u('d5'), '{"kind":"minor"}', 1, 'ok');
select pg_temp.as_postgres();
select is((select count(*)::int from public.coach_reports), 0, 'under 18: none stays');

-- Deleting the account.
insert into public.coach_reports (space_id, user_id, reason) values (pg_temp.u('a1'), pg_temp.u('e2'), 'wrong');
delete from public.profiles where id = pg_temp.u('e2');
select is((select count(*)::int from public.coach_reports), 0, 'a deleted account leaves none');
select ok(not has_function_privilege('anon', 'public.coach_reports_for_owner(uuid)', 'execute') and not has_function_privilege('anon', 'public.coach_report_save(uuid, uuid, uuid, text, text, text, text)', 'execute')
  and not has_table_privilege('anon', 'public.coach_reports', 'select'), 'nobody signed out reaches any of it');

select * from finish();
rollback;
