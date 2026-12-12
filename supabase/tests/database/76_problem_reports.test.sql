-- Dec-58: "Report a problem". A member reports; they see only their own; an admin of the Space sees
-- it and marks it handled (audited); a member of another Space sees nothing. Own rows only (F-09).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(9);

insert into auth.users (id, email) values
  ('f7600000-0000-4000-8000-0000000000e1', 'p76-member@example.test'),
  ('f7600000-0000-4000-8000-0000000000e2', 'p76-other@example.test'),
  ('f7600000-0000-4000-8000-0000000000e3', 'p76-admin@example.test'),
  ('f7600000-0000-4000-8000-0000000000e4', 'p76-elsewhere@example.test');
insert into public.spaces (id, slug, name) values
  ('f7600000-0000-4000-8000-0000000000a1', 'p76-report', 'Report'),
  ('f7600000-0000-4000-8000-0000000000a2', 'p76-elsewhere', 'Elsewhere');
insert into public.memberships (space_id, user_id, role) values
  ('f7600000-0000-4000-8000-0000000000a1', 'f7600000-0000-4000-8000-0000000000e1', 'member'),
  ('f7600000-0000-4000-8000-0000000000a1', 'f7600000-0000-4000-8000-0000000000e2', 'member'),
  ('f7600000-0000-4000-8000-0000000000a1', 'f7600000-0000-4000-8000-0000000000e3', 'admin'),
  ('f7600000-0000-4000-8000-0000000000a2', 'f7600000-0000-4000-8000-0000000000e4', 'admin');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select pg_temp.act_as('f7600000-0000-4000-8000-0000000000e1');
create temp table r on commit drop as
select public.report_problem('f7600000-0000-4000-8000-0000000000a1', '  The tick on Fajr did not save.  ', '/today', 'abc1234') as id;
select results_eq($$ select message, screen, app_version from public.problem_reports $$,
  $$ values ('The tick on Fajr did not save.', '/today', 'abc1234') $$, 'a member reports a problem, with the screen and version');
select throws_ok($$ select public.report_problem('f7600000-0000-4000-8000-0000000000a1', 'ok') $$, '22023', null, 'a report needs a few words');
select throws_ok($$ select public.report_problem('f7600000-0000-4000-8000-0000000000a2', 'Not my Space') $$, '42501', null, 'only in a Space they belong to');
select throws_ok(format('select public.handle_problem_report(%L)', (select id from r)), '42501', null, 'a member can''t mark it handled');
reset role;

select pg_temp.act_as('f7600000-0000-4000-8000-0000000000e2');
select is((select count(*)::int from public.problem_reports), 0, 'another member doesn''t see it');
reset role;

select pg_temp.act_as('f7600000-0000-4000-8000-0000000000e4');
select is((select count(*)::int from public.problem_reports), 0, 'an admin of another Space doesn''t see it');
reset role;

select pg_temp.act_as('f7600000-0000-4000-8000-0000000000e3');
select is((select count(*)::int from public.problem_reports), 1, 'the Space''s admin sees it');
select lives_ok(format('select public.handle_problem_report(%L)', (select id from r)), 'and marks it handled');
reset role;
select results_eq(
  $$ select p.handled_by::text, (select count(*)::int from public.audit_log a where a.target_id = p.id and a.action = 'problem_report.handled')
       from public.problem_reports p where p.id = (select id from r) $$,
  $$ values ('f7600000-0000-4000-8000-0000000000e3', 1) $$, 'handled by that admin, in the audit log');

select * from finish();
rollback;
