begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(8);

insert into auth.users (id, email) values
  ('a4040000-0000-4000-8000-0000000000e1', 'g04-backfill-lift@example.test'),
  ('a4040000-0000-4000-8000-0000000000e2', 'g04-backfill-hold@example.test'),
  ('a4040000-0000-4000-8000-0000000000e3', 'g04-backfill-white@example.test'),
  ('a4040000-0000-4000-8000-0000000000e4', 'g04-backfill-left@example.test');
insert into public.spaces(id, slug, name)
values ('a4040000-0000-4000-8000-0000000000a1', 'g04-backfill', 'G-04 synthetic');
insert into public.space_settings(space_id) values ('a4040000-0000-4000-8000-0000000000a1');
insert into public.memberships(space_id, user_id, status)
select 'a4040000-0000-4000-8000-0000000000a1', id, case when email like '%left%' then 'left' else 'active' end
  from auth.users where email like 'g04-backfill-%@example.test';

insert into public.xp_ledger(space_id, user_id, amount, key, reason)
values ('a4040000-0000-4000-8000-0000000000a1', 'a4040000-0000-4000-8000-0000000000e1', 4000, 'g04-fixture-xp', 'test');
-- Simulate an existing synthetic member whose historical Green promotion was never backfilled.
delete from public.member_belts
 where space_id = 'a4040000-0000-4000-8000-0000000000a1'
   and user_id = 'a4040000-0000-4000-8000-0000000000e1' and rank > 1;
insert into public.member_belts (space_id, user_id, belt, rank, xp_at, seen_at)
values ('a4040000-0000-4000-8000-0000000000a1', 'a4040000-0000-4000-8000-0000000000e2', 'black', 5, 0, now());

select private.g04_backfill_belts();
create temp view g04_report as
select m.user_id, r.old_belt, r.new_belt, r.xp, r.recorded_at
  from private.g04_belt_backfill_report r join public.memberships m on m.id = r.membership_id
 where m.space_id = 'a4040000-0000-4000-8000-0000000000a1';

select results_eq(
  $$ select old_belt, new_belt, xp from g04_report order by user_id $$,
  $$ values ('yellow','green',4000), ('black','black',0), ('white','white',0) $$,
  'all current memberships show old belt, new belt, and XP; a held Black remains Black');
select is((select count(*)::int from g04_report), 3, 'unchanged members included; left membership excluded');
select is((select count(*)::int from public.member_belts where user_id = 'a4040000-0000-4000-8000-0000000000e1' and belt = 'green'), 1,
          'one Green row was backfilled');
select ok((select seen_at is not null from public.member_belts where user_id = 'a4040000-0000-4000-8000-0000000000e1' and belt = 'green'),
          'historical catch-up is already marked seen');
select is((select belt from public.member_belts where user_id = 'a4040000-0000-4000-8000-0000000000e2' order by rank desc limit 1), 'black',
          'the existing row is not deleted or demoted');
create temp table g04_first_report as table g04_report;
select private.g04_backfill_belts();
select results_eq(
  $$ select * from g04_report order by user_id $$,
  $$ select * from g04_first_report order by user_id $$, 'rerun preserves original before-and-after rows');
select ok(not has_function_privilege('authenticated', 'private.g04_backfill_belts()', 'EXECUTE'), 'members cannot invoke the backfill');
select ok(not has_table_privilege('authenticated', 'private.g04_belt_backfill_report', 'SELECT'), 'members cannot read the private report');
select * from finish();
rollback;
