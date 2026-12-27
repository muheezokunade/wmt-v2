-- KNOW-AGAIN (20270223007000): Know a surah's questions come back after 1, 3, 7 and 30 days, five a day, private to the member.
-- Space S: m1 (Lagos) answers; m2 is another member, ad an admin, and a signed-out visitor tries too. Own rows (7a0-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(31);

create function pg_temp.id(x text) returns uuid language sql as $$ select ('7a000000-0000-4000-8000-0000000000' || x)::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) is null $$;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p_user), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.k(n int) returns text language sql as $$ select lpad(to_hex(n), 16, '0') $$;
create function pg_temp.answer(p_user text, p_surah int, p_answers jsonb) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.act_as(p_user);
  v := public.record_surah_answers(pg_temp.id('a1'), p_surah, p_answers);
  execute 'reset role';
  return v;
end $$;
create function pg_temp.returns(p_user text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.act_as(p_user);
  v := public.my_surah_returns(pg_temp.id('a1'));
  execute 'reset role';
  return v;
end $$;
create function pg_temp.row(p_q text, p_surah int default 103) returns text language sql as $$
  select step || ' ' || coalesce(due_on::text, 'done') from private.surah_returns where user_id = pg_temp.id('e1') and surah = p_surah and question = p_q $$;
create function pg_temp.a(p_q text, p_right boolean) returns jsonb language sql as $$ select jsonb_build_array(jsonb_build_object('question', p_q, 'right', p_right)) $$;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users (id, email) values (pg_temp.id('e1'), '7a0-1@example.test'), (pg_temp.id('e2'), '7a0-2@example.test'), (pg_temp.id('e9'), '7a0-9@example.test');
update public.profiles set time_zone = 'Africa/Lagos' where id in (pg_temp.id('e1'), pg_temp.id('e2'), pg_temp.id('e9'));
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), '7a0-know', 'Sample Circle');
insert into public.memberships (space_id, user_id, role) values
  (pg_temp.id('a1'), pg_temp.id('e1'), 'member'), (pg_temp.id('a1'), pg_temp.id('e2'), 'member'), (pg_temp.id('a1'), pg_temp.id('e9'), 'admin');

-- Wed 3 Feb, 10pm in Lagos: m1 does Al-'Asr's quiz. One right, one wrong: both come back tomorrow.
select pg_temp.at('2027-02-03 21:00+00');
select is(pg_temp.answer('e1', 103, jsonb_build_array(jsonb_build_object('question', pg_temp.k(1), 'right', true), jsonb_build_object('question', pg_temp.k(2), 'right', false))),
  '{"due": [], "allowed": 5}'::jsonb, 'a first quiz: nothing due today, five allowed');
select is(pg_temp.row(pg_temp.k(1)), '0 2027-02-04', 'right the first time: back after 1 day');
select is(pg_temp.row(pg_temp.k(2)), '0 2027-02-04', 'wrong: back after 1 day');
-- The same quiz again tonight, right: not due, so nothing moves (and a second send from a bad network is harmless).
select pg_temp.answer('e1', 103, pg_temp.a(pg_temp.k(1), true)) is not null;
select pg_temp.answer('e1', 103, pg_temp.a(pg_temp.k(1), true)) is not null;
select is(pg_temp.row(pg_temp.k(1)), '0 2027-02-04', 'again before it''s due, right: nothing changes');
-- Midnight in Lagos is 11pm UTC: at 11:30pm UTC it's already the 4th there, so both are due.
select pg_temp.at('2027-02-03 23:30+00');
select is(pg_temp.returns('e1') -> 'due', jsonb_build_array(jsonb_build_object('surah', 103, 'question', pg_temp.k(1)), jsonb_build_object('surah', 103, 'question', pg_temp.k(2))),
  'the member''s own midnight: both are due');
-- 1 → 3 → 7 → 30 days, then done, each answered right on the day it's due.
select pg_temp.at('2027-02-04 09:00+00');
select pg_temp.answer('e1', 103, pg_temp.a(pg_temp.k(1), true)) is not null;
select is(pg_temp.row(pg_temp.k(1)), '1 2027-02-07', 'right when due: back after 3 days');
select is(pg_temp.returns('e1') ->> 'allowed', '4', 'one came back today: four more allowed');
select pg_temp.at('2027-02-07 09:00+00');
select pg_temp.answer('e1', 103, pg_temp.a(pg_temp.k(1), true)) is not null;
select is(pg_temp.row(pg_temp.k(1)), '2 2027-02-14', 'then 7 days');
select pg_temp.at('2027-02-14 09:00+00');
select pg_temp.answer('e1', 103, pg_temp.a(pg_temp.k(1), true)) is not null;
select is(pg_temp.row(pg_temp.k(1)), '3 2027-03-16', 'then 30 days');
select pg_temp.at('2027-03-17 09:00+00');
select pg_temp.answer('e1', 103, pg_temp.a(pg_temp.k(1), true)) is not null;
select is(pg_temp.row(pg_temp.k(1)), '4 done', 'right after 30 days: done, never due again');
select pg_temp.answer('e1', 103, pg_temp.a(pg_temp.k(1), true)) is not null;
select is(pg_temp.row(pg_temp.k(1)), '4 done', 'done and right again: stays done');
-- Wrong at any time goes back to 1 day, even when it wasn't due, even when it was done.
select pg_temp.answer('e1', 103, pg_temp.a(pg_temp.k(1), false)) is not null;
select is(pg_temp.row(pg_temp.k(1)), '0 2027-03-18', 'done, then wrong: back to 1 day');
select pg_temp.answer('e1', 103, pg_temp.a(pg_temp.k(1), false)) is not null;
select is(pg_temp.row(pg_temp.k(1)), '0 2027-03-18', 'wrong again the same day: still 1 day (a second send changes nothing)');

-- Five a day, in the day: 12 due; after five come back, none more today, however often the list is asked for.
select pg_temp.at('2027-04-01 09:00+00');
select pg_temp.answer('e1', 108, (select jsonb_agg(jsonb_build_object('question', pg_temp.k(100 + n), 'right', true)) from generate_series(1, 12) n)) is not null;
select pg_temp.at('2027-04-02 09:00+00');
select is((pg_temp.returns('e1') -> 'due') @> jsonb_build_array(jsonb_build_object('surah', 108, 'question', pg_temp.k(101))), true, 'twelve due the next day');
select is(pg_temp.returns('e1') ->> 'allowed', '5', 'five allowed before any come back');
select pg_temp.answer('e1', 108, (select jsonb_agg(jsonb_build_object('question', pg_temp.k(100 + n), 'right', true)) from generate_series(1, 5) n)) is not null;
select is(pg_temp.returns('e1') ->> 'allowed', '0', 'after five came back: none more today');
select is(pg_temp.returns('e1') ->> 'allowed', '0', 'asked again the same afternoon: still none');
select pg_temp.at('2027-04-03 09:00+00');
select is(pg_temp.returns('e1') ->> 'allowed', '5', 'the next day: five again');

-- A reworded or removed question doesn't block the list: every due key comes back (up to 50), oldest first.
select pg_temp.at('2027-05-01 09:00+00');
select pg_temp.answer('e1', 112, (select jsonb_agg(jsonb_build_object('question', pg_temp.k(200 + n), 'right', true)) from generate_series(1, 5) n)) is not null;
select pg_temp.at('2027-05-02 09:00+00');
select pg_temp.answer('e1', 112, pg_temp.a(pg_temp.k(299), true)) is not null;
select pg_temp.at('2027-05-03 09:00+00');
select is((select count(*)::int from jsonb_array_elements(pg_temp.returns('e1') -> 'due') e where e ->> 'surah' = '112'), 6,
  'five old keys in front of one real one: all six are listed, so the app can show the real one');
select is((select count(*)::int from jsonb_array_elements(pg_temp.returns('e1') -> 'due')) <= 50, true, 'never more than 50 keys');

-- What comes in is checked.
select throws_ok($$ select pg_temp.answer('e1', 103, (select jsonb_agg(jsonb_build_object('question', pg_temp.k(n), 'right', true)) from generate_series(300, 330) n)) $$,
  '22023', 'bad_answers', 'at most 30 answers a call');
select throws_ok($$ select pg_temp.answer('e1', 103, jsonb_build_array(jsonb_build_object('question', pg_temp.k(7), 'right', true), jsonb_build_object('question', pg_temp.k(7), 'right', false))) $$,
  '22023', 'bad_answers', 'each question once');
select throws_ok($$ select pg_temp.answer('e1', 103, pg_temp.a('ABCDEF0123456789', true)) $$, '22023', 'bad_answers', 'only 16 lowercase hex characters');
select throws_ok($$ select pg_temp.answer('e1', 115, pg_temp.a(pg_temp.k(1), true)) $$, '22023', 'bad_surah', 'a surah that exists');

-- Private: another member, an admin and a signed-out visitor get nothing of m1's.
select is(pg_temp.returns('e2'), '{"due": [], "allowed": 5}'::jsonb, 'another member sees only their own (none)');
select is(pg_temp.returns('e9'), '{"due": [], "allowed": 5}'::jsonb, 'an admin sees only their own (none)');
set local role authenticated;
select throws_ok($$ select count(*) from private.surah_returns $$, '42501', null, 'the table itself: refused to a signed-in member');
reset role;
set local role anon;
select throws_ok($$ select public.my_surah_returns('7a000000-0000-4000-8000-0000000000a1') $$, '42501', null, 'a signed-out visitor can''t call it');
reset role;
-- Download my data has them; the account going takes them with it.
select is((select count(*)::int from private.surah_returns where user_id = pg_temp.id('e1')) > 0, true, 'm1 has rows');
select ok(pg_get_functiondef('public.export_my_data()'::regprocedure) like '%''surah_returns''%', 'Download my data includes them');
delete from auth.users where id = pg_temp.id('e1');
select is((select count(*)::int from private.surah_returns where user_id = pg_temp.id('e1')), 0, 'the account goes, and its rows with it');

select * from finish();
rollback;
