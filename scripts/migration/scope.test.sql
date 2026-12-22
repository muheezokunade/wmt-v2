-- MOVE-RUNNING (#698, Muheez 22 Dec: "only those with a running membership"): who scope.sql takes for the move, with
-- made-up old-app rows on a local database (run by the MG-02 compare workflow). Rolls back.
--   psql "$LOCAL_DB_URL" -X -qAt -v ON_ERROR_STOP=1 -f scripts/migration/scope.test.sql
\set ON_ERROR_STOP on
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);
-- scope.sql makes its temp tables later.
set local check_function_bodies = off;

-- Six old-app members. Paid months run from the 1st for one month.
insert into migration.old_users (id, email, is_active, is_admin, created_at)
select ('5c000000-0000-4000-8000-00000000000' || n)::uuid, 'scope-' || n || '@example.test', true, false, '2026-06-01' from generate_series(1, 6) n;
insert into migration.old_membership_payments (id, user_id, month_start, amount, confirmed, confirmed_at) values
  -- 1: December paid and confirmed: running past the 29th.
  (gen_random_uuid(), '5c000000-0000-4000-8000-000000000001', '2026-12-01', 5000, true, '2026-12-01 10:00+00'),
  -- 2: November only: ended on 1 December.
  (gen_random_uuid(), '5c000000-0000-4000-8000-000000000002', '2026-11-01', 5000, true, '2026-11-01 10:00+00'),
  -- 3: December paid, but nobody confirmed it.
  (gen_random_uuid(), '5c000000-0000-4000-8000-000000000003', '2026-12-01', 5000, false, null),
  -- 4: January paid ahead, confirmed.
  (gen_random_uuid(), '5c000000-0000-4000-8000-000000000004', '2027-01-01', 5000, true, '2026-12-20 10:00+00');
-- 5: no payment at all. 6: no payment either, but moved in the beta on 20 December.
insert into migration.id_map (old_table, old_id, new_id, moved_at)
values ('users', '5c000000-0000-4000-8000-000000000006', gen_random_uuid(), '2026-12-20 09:00+00');
-- 5 again, moved by a run earlier tonight that stopped half way (after moved_before).
insert into migration.id_map (old_table, old_id, new_id, moved_at)
values ('users', '5c000000-0000-4000-8000-000000000005', gen_random_uuid(), '2026-12-29 22:35+00');

create function pg_temp.scoped() returns text language sql as $$
  select coalesce(string_agg(right(id::text, 1), ',' order by id), '') from scope_old where id::text like '5c000000-%' $$;
create function pg_temp.left_out() returns text language sql as $$
  select coalesce(string_agg(right(id::text, 1), ',' order by id), '') from scope_left_out where id::text like '5c000000-%' $$;

-- No running_on: everyone (the beta families' own move).
\set families ''
\set moved_before ''
\set running_on ''
\ir scope.sql
select is(pg_temp.scoped(), '1,2,3,4,5,6', 'no running_on: everyone on the old app');

-- The night of the 29th: running_on and moved_before.
\set moved_before '2026-12-29'
\set running_on '2026-12-29'
\ir scope.sql
select is(pg_temp.scoped(), '1,4,5', 'the 29th: December paid, January paid ahead, and the one a stopped run already moved');
select ok(position('2' in pg_temp.scoped()) = 0, 'a month that ended on 1 December: left on the old app');
select ok(position('3' in pg_temp.scoped()) = 0, 'a payment nobody confirmed: left on the old app (counted, to be confirmed first)');
select ok(position('6' in pg_temp.scoped()) = 0, 'the beta (moved on 20 December): left out by moved_before, never run again');
select is(pg_temp.left_out(), '2,3', 'who the running rule leaves out: the lapsed and the unconfirmed (5 is already moved, 6 left out by moved_before)');

-- 1 January: running_on the 31st, moved_before the 1st.
\set moved_before '2027-01-01'
\set running_on '2026-12-31'
\ir scope.sql
select is(pg_temp.scoped(), '1,4', '1 Jan: December payers (to 1 Jan) and January payers; everyone moved before is left out');

-- A wrong year in running_on would move nearly everyone who ever paid: it must not pass silently.
\set moved_before '2026-12-29'
\set running_on '2025-12-29'
\ir scope.sql
select is(pg_temp.scoped(), '1,2,4,5', 'a wrong year takes in the lapsed member too: Go live''s date check (check-dates.sh) has to stop it first');

-- Running it again on the night takes the same people.
\set moved_before '2026-12-29'
\set running_on '2026-12-29'
\ir scope.sql
select is(pg_temp.scoped(), '1,4,5', 'again: the same three');

select * from finish();
rollback;
