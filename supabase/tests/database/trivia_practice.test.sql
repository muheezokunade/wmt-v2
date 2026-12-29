-- TRIVIA-PRACTICE (Reviewer #830 07:18): practising goes through record_surah_answers, one call a surah, so it moves the same returns
-- and nothing else: a right answer before its day changes nothing, a wrong one goes back to 1 day. Own rows (7b0-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(6);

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

insert into auth.users (id, email) values (pg_temp.id('e1'), '7b0-1@example.test');
update public.profiles set time_zone = 'Africa/Lagos' where id = pg_temp.id('e1');
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), '7b0-practise', 'Sample Circle');
insert into public.memberships (space_id, user_id, role) values (pg_temp.id('a1'), pg_temp.id('e1'), 'member');

-- Mon 1 Feb: Al-'Asr's quiz. Both come back on the 2nd.
select pg_temp.at('2027-02-01 09:00+00');
select pg_temp.answer('e1', 103, pg_temp.a(pg_temp.k(1), true) || pg_temp.a(pg_temp.k(2), true)) is not null;
-- The same evening, "All the surahs" practice: Al-'Asr's two again (right), and Al-Kawthar's one met for the first time.
-- One call a surah, as the practice screen sends them.
select pg_temp.at('2027-02-01 18:00+00');
select pg_temp.answer('e1', 103, pg_temp.a(pg_temp.k(1), true) || pg_temp.a(pg_temp.k(2), false)) is not null;
select pg_temp.answer('e1', 108, pg_temp.a(pg_temp.k(7), false)) is not null;
select is(pg_temp.row(pg_temp.k(1)), '0 2027-02-02', 'practised right before its day: nothing moves on');
select is(pg_temp.row(pg_temp.k(2)), '0 2027-02-02', 'practised wrong: back after 1 day (tomorrow)');
select is(pg_temp.row(pg_temp.k(7), 108), '0 2027-02-02', 'a question first met in practice comes back tomorrow');
-- Tue 2 Feb: practising a due one right moves it on, as its own day's quiz would.
select pg_temp.at('2027-02-02 09:00+00');
select pg_temp.answer('e1', 103, pg_temp.a(pg_temp.k(1), true)) is not null;
select is(pg_temp.row(pg_temp.k(1)), '1 2027-02-05', 'practised right on its day: back after 3 days');
-- A wrong answer later starts again at 1 day, whatever the step.
select pg_temp.at('2027-02-03 09:00+00');
select pg_temp.answer('e1', 103, pg_temp.a(pg_temp.k(1), false)) is not null;
select is(pg_temp.row(pg_temp.k(1)), '0 2027-02-04', 'practised wrong at any time: back after 1 day');
select is((select count(*)::int from private.surah_returns where user_id = pg_temp.id('e1')), 3, 'nothing else is kept: one row a question');
select * from finish();
rollback;
