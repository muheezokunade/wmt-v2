-- QUESTION-REPORT (Reviewer #830 09:32): reports are the member's own and nobody else reads them; one open report a member a
-- question; admins see the count, the choices and the notes but never who; "Looked at, nothing wrong", withdraw and bring back
-- are admins' only; the withdrawn list is read within the Space only; Download my data and deleting the account cover the
-- reports. Own rows (7c0-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(25);

create function pg_temp.id(x text) returns uuid language sql as $$ select ('7c000000-0000-4000-8000-0000000000' || x)::uuid $$;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p_user), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.k(n int) returns text language sql as $$ select lpad(to_hex(n), 16, '0') $$;
create function pg_temp.report(p_user text, p_q text, p_choice text default 'answer', p_note text default null, p_space text default 'a1')
returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.act_as(p_user);
  v := public.report_question(pg_temp.id(p_space), 103, p_q, p_choice, p_note);
  execute 'reset role';
  return v;
end $$;
create function pg_temp.admin_list(p_user text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.act_as(p_user);
  v := public.question_reports_for_admin(pg_temp.id('a1'));
  execute 'reset role';
  return v;
end $$;
create function pg_temp.as_user(p_user text, p_sql text) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(p_user);
  execute p_sql;
  execute 'reset role';
end $$;
create function pg_temp.withdraw(p_user text, p_q text) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(p_user);
  perform public.withdraw_question(pg_temp.id('a1'), 103, p_q);
  execute 'reset role';
end $$;
create function pg_temp.withdrawn_seen(p_user text) returns bigint language plpgsql as $$
declare v bigint;
begin
  perform pg_temp.act_as(p_user);
  select count(*) into v from public.withdrawn_questions;
  execute 'reset role';
  return v;
end $$;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users (id, email) values
  (pg_temp.id('e1'), '7c0-1@example.test'), (pg_temp.id('e2'), '7c0-2@example.test'),
  (pg_temp.id('d1'), '7c0-admin@example.test'), (pg_temp.id('f1'), '7c0-out@example.test');
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), '7c0-circle', 'Sample Circle'), (pg_temp.id('b1'), '7c0-other', 'Other Circle');
insert into public.memberships (space_id, user_id, role) values
  (pg_temp.id('a1'), pg_temp.id('e1'), 'member'), (pg_temp.id('a1'), pg_temp.id('e2'), 'member'),
  (pg_temp.id('a1'), pg_temp.id('d1'), 'admin'), (pg_temp.id('b1'), pg_temp.id('f1'), 'member');

-- Reporting.
select is(pg_temp.report('e1', pg_temp.k(1), 'answer', '  The answer looks wrong to me  '), 'sent', 'a member reports a question');
select is(pg_temp.report('e1', pg_temp.k(1), 'unclear'), 'already', 'a second report on the same open question: already, nothing stored');
select is((select count(*) from private.question_reports where user_id = pg_temp.id('e1')), 1::bigint, 'one open report a member a question');
select is((select note from private.question_reports where user_id = pg_temp.id('e1')), 'The answer looks wrong to me', 'the note is trimmed');
select is(pg_temp.report('e2', pg_temp.k(1), 'unclear'), 'sent', 'another member can report the same question');
select throws_ok($$ select pg_temp.report('f1', pg_temp.k(1)) $$, '42501', 'not_allowed', 'someone outside the Space can''t report there');
select throws_ok($$ select pg_temp.report('e1', 'not-a-key') $$, '22023', 'bad_question', 'only a key of the right shape');
select throws_ok($$ select pg_temp.report('e1', pg_temp.k(2), 'rude') $$, '22023', 'bad_choice', 'only the three choices');
select throws_ok($$ select pg_temp.report('e1', pg_temp.k(2), 'other', repeat('x', 501)) $$, '22023', 'note_too_long', 'a note of up to 500 characters');
select throws_ok($$ select pg_temp.as_user('e1', 'select count(*) from private.question_reports') $$, '42501', null, 'members can''t read the reports table');

-- c840, 2: at most 20 a member a day.
select is((select array_agg(pg_temp.report('e2', pg_temp.k(n), 'other')) from generate_series(200, 218) n), array_fill('sent'::text, array[19]), 'a member can send up to 20 a day (one already, nineteen more)');
select is(pg_temp.report('e2', pg_temp.k(219), 'other'), 'limit', 'the 21st that day: limit, nothing stored');
delete from private.question_reports where user_id = pg_temp.id('e2') and question <> pg_temp.k(1);

-- The admin list: the count, the choices and the notes, never who.
select is(pg_temp.admin_list('d1') -> 0 ->> 'reports', '2', 'the admin sees the question once, with its two reports');
select is((pg_temp.admin_list('d1') -> 0) - 'first_at' - 'last_at',
          jsonb_build_object('surah', 103, 'question', pg_temp.k(1), 'reports', 2, 'answer', 1, 'unclear', 1, 'other', 0,
                             'notes', jsonb_build_array('The answer looks wrong to me')),
          'exactly the question, the count, the choices and the notes: no member id');
select ok(pg_temp.admin_list('d1')::text not like '%' || pg_temp.id('e1') || '%' and pg_temp.admin_list('d1')::text not like '%' || pg_temp.id('e2') || '%', 'no member id anywhere in it');
select throws_ok($$ select pg_temp.admin_list('e1') $$, '42501', null, 'a member can''t read the admin list');
select is((private.admin_waiting(pg_temp.id('a1'), pg_temp.id('d1')) ->> 'questions')::int, 1, 'the admin home counts it as waiting');

-- Looked at, nothing wrong: it leaves the list; a new report brings it back.
select pg_temp.as_user('d1', format('select public.question_looked_at(%L, %L)', pg_temp.id('a1'), pg_temp.k(1)));
select is(pg_temp.admin_list('d1'), '[]'::jsonb, 'looked at, nothing wrong: off the list');
select is(pg_temp.report('e1', pg_temp.k(1), 'other'), 'sent', 'once looked at, the member can report it again, and it comes back');

-- Withdraw and bring back: admins only; the list readable within the Space only.
select throws_ok($$ select pg_temp.withdraw('e1', pg_temp.k(1)) $$, '42501', null, 'a member can''t withdraw a question');
select pg_temp.withdraw('d1', pg_temp.k(1));
select is(array[pg_temp.withdrawn_seen('e1'), pg_temp.withdrawn_seen('f1')], array[1::bigint, 0::bigint], 'withdrawn: the Space''s members see it, others don''t');
select is((private.admin_waiting(pg_temp.id('a1'), pg_temp.id('d1')) ->> 'questions')::int, 0, 'withdrawing marks its reports looked at');
select pg_temp.as_user('d1', format('select public.restore_question(%L, %L)', pg_temp.id('a1'), pg_temp.k(1)));
select is(pg_temp.withdrawn_seen('e1'), 0::bigint, 'brought back');

-- Download my data, and deleting the account.
select pg_temp.as_user('e1', 'select set_config(''wmt.x'', public.export_my_data()::text, true)');
select is(jsonb_array_length(current_setting('wmt.x')::jsonb -> 'question_reports'), 2, 'Download my data has the member''s own two reports');
delete from auth.users where id = pg_temp.id('e1');
select is((select count(*) from private.question_reports where user_id = pg_temp.id('e1')), 0::bigint, 'deleting the account deletes the reports');

select * from finish();
rollback;
