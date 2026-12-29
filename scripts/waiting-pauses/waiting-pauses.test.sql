-- WAITING-PAUSES' own test (Reviewer, #830 28 Dec 15:57): only requests still waiting, everything or some actions, and
-- never the reason or photo. Rolls back. Prints TAP.
-- psql -X -v ON_ERROR_STOP=1 -f scripts/waiting-pauses/waiting-pauses.test.sql (a throwaway local database with every migration).
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
\ir checks.sql
begin;
create function pg_temp.ok(p_n int, p_ok boolean, p_what text) returns text language sql as $$
  select case when coalesce(p_ok, false) then 'ok ' else 'not ok ' end || p_n || ' - ' || p_what $$;
create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('0a17a000-0000-4000-8000-0000000000' || p)::uuid $$;
select '1..5';
insert into auth.users (id, email) select pg_temp.u(x), 'wp-test-' || x || '@example.test' from unnest(array['01','02','03','04']) x;
update public.profiles set first_name = 'Made-up' where id::text like '0a17a000-%';
insert into public.spaces (id, slug, name) values (pg_temp.u('a1'), 'waiting-pauses-test', 'Waiting pauses test');
insert into public.memberships (space_id, user_id, role, status)
select pg_temp.u('a1'), pg_temp.u(x), (case x when '01' then 'owner' else 'member' end)::public.space_role, case x when '04' then 'left' else 'active' end
  from unnest(array['01','02','03','04']) x;
select pg_temp.ok(1, (select count(*) from pg_temp.waiting_pauses()) = 0, 'none yet: none waiting');
-- 02: one waiting for everything, one already approved. 03: one waiting for two actions, one not approved, one cancelled.
-- 04 left the Space with one still waiting: still listed, marked.
insert into public.pause_requests (id, space_id, user_id, start_day, end_day, all_actions, series_ids, reason, status, created_at)
values (pg_temp.u('b1'), pg_temp.u('a1'), pg_temp.u('02'), '2027-01-04', '2027-01-10', true, '{}', 'A made-up reason that is long enough', 'waiting', '2026-12-28 09:00+00'),
       (pg_temp.u('b3'), pg_temp.u('a1'), pg_temp.u('03'), '2027-01-02', '2027-01-03', false, array[pg_temp.u('c1'), pg_temp.u('c2')], 'A made-up reason that is long enough', 'waiting', '2026-12-27 18:30+00'),
       (pg_temp.u('b4'), pg_temp.u('a1'), pg_temp.u('03'), '2027-01-20', '2027-01-22', true, '{}', 'A made-up reason that is long enough', 'cancelled', '2026-12-26 10:00+00'),
       (pg_temp.u('b6'), pg_temp.u('a1'), pg_temp.u('04'), '2027-01-05', '2027-01-06', true, '{}', 'A made-up reason that is long enough', 'waiting', '2026-12-28 10:00+00');
insert into public.pause_requests (id, space_id, user_id, start_day, end_day, all_actions, reason, status, note, decided_at, created_at)
values (pg_temp.u('b5'), pg_temp.u('a1'), pg_temp.u('03'), '2027-01-12', '2027-01-14', true, 'A made-up reason that is long enough', 'not_approved', 'A made-up note', now(), '2026-12-25 10:00+00');
insert into public.pause_requests (id, space_id, user_id, start_day, end_day, all_actions, reason, status, effective_from, decided_at, created_at)
values (pg_temp.u('b2'), pg_temp.u('a1'), pg_temp.u('02'), '2026-12-29', '2026-12-30', true, 'A made-up reason that is long enough', 'approved', '2026-12-29', now(), '2026-12-24 10:00+00');
create temp table w as select * from pg_temp.waiting_pauses();
select pg_temp.ok(2, (select array_agg(request_id order by sent_at) from w) = array[pg_temp.u('b3'), pg_temp.u('b1'), pg_temp.u('b6')],
  'the three still waiting, and none answered, cancelled or approved');
select pg_temp.ok(3, (select all_actions and actions is null from w where request_id = pg_temp.u('b1'))
                     and (select not all_actions and actions = 2 from w where request_id = pg_temp.u('b3'))
                     and (select start_day = '2027-01-02' and end_day = '2027-01-03' and sent_at = '2026-12-27 18:30+00' from w where request_id = pg_temp.u('b3')),
  'everything or some actions (how many), the days asked for, and when it was sent');
select pg_temp.ok(4, (select bool_and(still_member) from w where user_id <> pg_temp.u('04')) and not (select still_member from w where user_id = pg_temp.u('04')),
  'a member who left is still listed, and marked');
select pg_temp.ok(5, (select array_agg(attname::text order by attnum) from pg_attribute where attrelid = 'pg_temp.w'::regclass and attnum > 0 and not attisdropped)
                     = array['request_id', 'space_id', 'user_id', 'start_day', 'end_day', 'all_actions', 'actions', 'sent_at', 'still_member'],
  'never the reason or the photo');
rollback;
