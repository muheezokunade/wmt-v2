-- DAY-30 (a) (Muheez's yes, #27 22 Dec): the members moved on the night of 29 December get 30 December as a leave day
-- WMT gives. It closes as leave, uses none of their own leave (December's or the carry into January), and can't be
-- cancelled. Made-up members in WMT's group: Ada (e1) moved that night; Bisi (e2) had already booked the 30th herself;
-- Chi (e3) is in another group only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(14);
-- The restore test runs this on a copy of a live group too: its free days aren't this test's. Rolls back.
delete from public.free_days;

select set_config('wmt.test_now', '2026-12-29 22:40+00', true);  -- 11:40pm on the 29th in Lagos: the move
insert into auth.users (id, email)
select ('d3000000-0000-4000-8000-0000000000e' || n)::uuid, 'day30-' || n || '@example.test' from generate_series(1, 3) n;
insert into public.spaces (id, slug, name) values ('d3000000-0000-4000-8000-0000000000a2', 'day30-other', 'Other');
insert into public.memberships (space_id, user_id, created_at)
select (select id from public.spaces where slug = 'wmt'), ('d3000000-0000-4000-8000-0000000000e' || n)::uuid, '2026-12-29 22:35+00'
  from generate_series(1, 2) n;
insert into public.memberships (space_id, user_id) values ('d3000000-0000-4000-8000-0000000000a2', 'd3000000-0000-4000-8000-0000000000e3');
-- Bisi booked the 30th herself, before the move.
insert into public.leave_days (space_id, user_id, day)
values ((select id from public.spaces where slug = 'wmt'), 'd3000000-0000-4000-8000-0000000000e2', '2026-12-30');

create temp table wmt as select id from public.spaces where slug = 'wmt';
create temp table before_left as
select private.leave_left((table wmt), 'd3000000-0000-4000-8000-0000000000e1', '2026-12-01') as dec,
       private.leave_left((table wmt), 'd3000000-0000-4000-8000-0000000000e1', '2027-01-01') as jan;

select is(migration.give_move_leave('DAY30-1@example.test', '2026-12-30'), 1, 'DAY30-1: Ada is given the 30th (email in any case)');
select is(migration.give_move_leave('day30-1@example.test', '2026-12-30'), 0, 'DAY30-2: safe to run again: no second day');
select is((select count(*)::int from public.leave_days where user_id = 'd3000000-0000-4000-8000-0000000000e1' and day = '2026-12-30' and status = 'booked' and given = 'move'),
  1, 'DAY30-3: one booked leave day, marked as given at the move');
select is(private.leave_left((table wmt), 'd3000000-0000-4000-8000-0000000000e1', '2026-12-01'), (select dec from before_left),
  'DAY30-4: December''s leave left is unchanged');
select is(private.leave_left((table wmt), 'd3000000-0000-4000-8000-0000000000e1', '2027-01-01'), (select jan from before_left),
  'DAY30-5: and so is January''s, carry-over included');
select is(migration.give_move_leave('day30-2@example.test', '2026-12-30'), 0, 'DAY30-6: Bisi had booked it herself: nothing given');
select is((select given from public.leave_days where user_id = 'd3000000-0000-4000-8000-0000000000e2' and day = '2026-12-30' and status = 'booked'),
  null, 'DAY30-7: and her own booking stays her own');
select is(migration.give_move_leave('day30-3@example.test', '2026-12-30'), 0, 'DAY30-8: someone not in WMT''s group is given nothing');
select ok(not has_function_privilege('authenticated', 'migration.give_move_leave(text, date)', 'execute'),
  'DAY30-9: members can''t give themselves a day');

-- As Ada: her own leave still books, and the given day can't be cancelled.
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
select pg_temp.act_as('d3000000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.cancel_leave((select id from public.spaces where slug = 'wmt'), '2026-12-30') $$,
  'P0001', 'not_found', 'DAY30-10: the given day can''t be cancelled');
select is(public.book_leave((select id from public.spaces where slug = 'wmt'), '2026-12-31'), 0,
  'DAY30-11: her own December leave day still books (the given one used none of it)');
reset role;

-- On the 30th, after its lock: the day closes as leave and owes nothing.
select set_config('wmt.test_now', '2026-12-30 22:30+00', true);
select private.close_member_day((table wmt), 'd3000000-0000-4000-8000-0000000000e1', '2026-12-30');
select is((select status::text from public.day_results where user_id = 'd3000000-0000-4000-8000-0000000000e1' and day = '2026-12-30'),
  'leave', 'DAY30-12: the 30th closes as leave');
select is((select count(*)::int from public.miss_items where owner_id = 'd3000000-0000-4000-8000-0000000000e1'), 0,
  'DAY30-13: and owes nothing');

-- A group free day is a free day for everyone: nothing is given on it.
insert into public.free_days (space_id, day, reason) values ((table wmt), '2027-01-05', 'Test free day');
select is(migration.give_move_leave('day30-1@example.test', '2027-01-05'), 0, 'DAY30-14: nothing given on a free day');

select * from finish();
rollback;
