-- EXCUSED-OVERLAP (second audit, #27, 22 Dec): no two of a sister's excused periods share a day. The two-session
-- race is supabase/tests/excused_overlap_race_local.sh.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(12);

insert into auth.users (id, email) values
  ('7c3f0000-0000-4000-8000-0000000000e1', 'exc-ov-1@example.test'), ('7c3f0000-0000-4000-8000-0000000000e2', 'exc-ov-2@example.test');
update public.profiles set gender = 'sister', time_zone = 'UTC' where id::text like '7c3f0000-%';
create function pg_temp.add(p_user int, p_from date, p_to date, p_early date default null) returns void language sql as $$
  insert into public.excused_periods (user_id, starts_on, ends_on, ended_early_on)
  values (('7c3f0000-0000-4000-8000-0000000000e' || p_user)::uuid, p_from, p_to, p_early) $$;
-- The days a sister is excused in a range, however many rows say so.
create function pg_temp.days(p_user int) returns text language sql as $$
  select string_agg(d::date::text, ',' order by d) from generate_series('2027-03-01'::date, '2027-03-31', interval '1 day') d
   where private.is_excused(('7c3f0000-0000-4000-8000-0000000000e' || p_user)::uuid, d::date) $$;

select lives_ok($$ select pg_temp.add(1, '2027-03-10', '2027-03-15') $$, 'EXCUSED-OVERLAP-1: a period goes in');
select throws_ok($$ select pg_temp.add(1, '2027-03-10', '2027-03-12') $$, '23P01', null, 'EXCUSED-OVERLAP-2: the same start again is refused by the table');
select throws_ok($$ select pg_temp.add(1, '2027-03-14', '2027-03-20') $$, '23P01', null, 'EXCUSED-OVERLAP-3: so is one that shares its last day');
select lives_ok($$ select pg_temp.add(1, '2027-03-15', '2027-03-18') $$, 'EXCUSED-OVERLAP-4: one from the day she''s back is fine');
select lives_ok($$ select pg_temp.add(2, '2027-03-10', '2027-03-15') $$, 'EXCUSED-OVERLAP-5: and so is another sister''s, on the same days');
select lives_ok($$ select pg_temp.add(1, '2027-03-20', '2027-03-28', '2027-03-22'); select pg_temp.add(1, '2027-03-22', '2027-03-25') $$,
  'EXCUSED-OVERLAP-6: a period ended early frees the days after it');
select throws_ok($$ update public.excused_periods set ended_early_on = null where starts_on = '2027-03-20' $$, '23P01', null,
  'EXCUSED-OVERLAP-7: an update can''t make two overlap either');

-- A period that starts after her today (she moved to a zone where it's still the day before) -------------
select set_config('wmt.test_now', '2027-03-09 10:00+00', true);
select set_config('request.jwt.claims', '{"sub":"7c3f0000-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.start_excused('2027-03-12') $$, 'P0001', 'already_excused',
  'EXCUSED-OVERLAP-8: the app gets already_excused, not a database error');
reset role;

-- Rows that overlapped before the constraint: untangled without losing a row or a day --------------------
alter table public.excused_periods drop constraint excused_periods_no_overlap;
delete from public.excused_periods where user_id::text like '7c3f0000-%';
select pg_temp.add(1, '2027-03-02', '2027-03-05'), pg_temp.add(1, '2027-03-02', '2027-03-08'), pg_temp.add(1, '2027-03-02', '2027-03-08'),
       pg_temp.add(1, '2027-03-07', '2027-03-12'), pg_temp.add(1, '2027-03-08', '2027-03-10'), pg_temp.add(1, '2027-03-20', '2027-03-22');
create temp table before as select pg_temp.days(1) as days;
select cmp_ok(private.untangle_excused_periods(), '>=', 1, 'EXCUSED-OVERLAP-9: old overlaps are untangled');
select is(pg_temp.days(1), (select days from before), 'EXCUSED-OVERLAP-10: her excused days are exactly the same');
select is((select count(*)::int from public.excused_periods where user_id = '7c3f0000-0000-4000-8000-0000000000e1'), 6, 'EXCUSED-OVERLAP-11: and no row is lost');
select lives_ok($$ alter table public.excused_periods add constraint excused_periods_no_overlap
  exclude using gist (user_id with =, daterange(starts_on, coalesce(ended_early_on, ends_on)) with &&) $$,
  'EXCUSED-OVERLAP-12: so the constraint goes on');

select * from finish();
rollback;
