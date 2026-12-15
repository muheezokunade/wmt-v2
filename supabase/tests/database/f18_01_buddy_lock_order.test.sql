-- F18-01: a day award takes the member's and her buddy's day-balance locks, in one fixed order,
-- before it touches either balance, so two buddies' days closing at once can't deadlock.
-- The two-session proof is supabase/tests/f18_01_buddy_lock_local.sh; this checks the contract
-- in one session. Synthetic data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(5);

insert into auth.users (id, email) values
  ('f1801000-0000-4000-8000-0000000000a1', 'f18-01-a@example.test'),
  ('f1801000-0000-4000-8000-0000000000b1', 'f18-01-b@example.test'),
  ('f1801000-0000-4000-8000-0000000000c1', 'f18-01-c@example.test');
update public.profiles set gender = 'sister', time_zone = 'UTC' where id::text like 'f1801000-%';
insert into public.spaces (id, slug, name) values ('f1801000-0000-4000-8000-000000000001', 'f18-01', 'F18-01, disposable');
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note, blocked_day_is_missed)
values ('f1801000-0000-4000-8000-000000000001', false, false, false)
on conflict (space_id) do update set miss_reflection_note = false, miss_buddy_note = false, blocked_day_is_missed = false;
insert into public.memberships (space_id, user_id, created_at)
select 'f1801000-0000-4000-8000-000000000001', id, '2030-01-01' from auth.users where id::text like 'f1801000-%';
insert into public.buddy_families (id, space_id, name) values ('f1801000-0000-4000-8000-000000000002', 'f1801000-0000-4000-8000-000000000001', 'F18-01 fictional family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('f1801000-0000-4000-8000-000000000001', 'f1801000-0000-4000-8000-000000000002',
   'f1801000-0000-4000-8000-0000000000a1', 'f1801000-0000-4000-8000-0000000000b1', 'buddy', '2030-01-01');

-- The day-balance locks this session holds, by member.
create function pg_temp.holds(p_member text) returns boolean language sql as $$
  select exists (select 1 from pg_locks l
                  where l.locktype = 'advisory' and l.pid = pg_backend_pid() and l.objsubid = 1
                    and ((l.classid::bigint << 32) | l.objid::bigint)
                        = hashtextextended('wmt.day_balances:f1801000-0000-4000-8000-000000000001:' || p_member, 0)) $$;

select set_config('wmt.test_now', '2030-01-11 09:00+00', true) is null;
select private.close_member_day('f1801000-0000-4000-8000-000000000001', 'f1801000-0000-4000-8000-0000000000a1', '2030-01-10');
select ok(pg_temp.holds('f1801000-0000-4000-8000-0000000000a1') and pg_temp.holds('f1801000-0000-4000-8000-0000000000b1'),
  'F18-01: closing A''s day holds the day-balance locks of A and of B, her buddy on record that day');
select ok(not pg_temp.holds('f1801000-0000-4000-8000-0000000000c1'),
  'F18-01: and not of a member who isn''t her buddy');
select ok(not has_function_privilege('authenticated', 'private.lock_day_balances(uuid,uuid,date)', 'execute')
      and not has_function_privilege('anon', 'private.lock_day_balances(uuid,uuid,date)', 'execute'),
  'F18-01: members cannot take these locks themselves');
-- A member with no buddy still closes, and the award is unchanged.
select is(private.close_member_day('f1801000-0000-4000-8000-000000000001', 'f1801000-0000-4000-8000-0000000000c1', '2030-01-10'),
  'no_tasks'::public.day_status, 'F18-01: a member with no buddy closes as before');
select is((select count(*)::int from public.coin_ledger where space_id = 'f1801000-0000-4000-8000-000000000001'), 0,
  'F18-01: no coins moved for days with nothing to award');
select * from finish();
rollback;
