-- F-18 group 1: day and buddy awards and their corrections, from the request to the rows.
-- Proves, for one synthetic member (A) and her buddy (B): authorisation, repeats, audit and
-- reconstruction. Locking needs two real sessions: supabase/tests/f18_coin_paths_local.sh.
-- Synthetic data only; everything rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(29);

insert into auth.users (id, email) values
  ('f1810000-0000-4000-8000-0000000000a1', 'f18-g1-a@example.test'),
  ('f1810000-0000-4000-8000-0000000000b1', 'f18-g1-b@example.test'),
  ('f1810000-0000-4000-8000-0000000000c1', 'f18-g1-other@example.test'),
  ('f1810000-0000-4000-8000-0000000000d1', 'f18-g1-admin@example.test');
update public.profiles set gender = 'sister', time_zone = 'UTC' where id::text like 'f1810000-%';
insert into public.spaces (id, slug, name) values ('f1810000-0000-4000-8000-000000000001', 'f18-g1', 'F18 group 1, disposable');
-- Group 1 alone: no missed-day items, and a blocked day isn't a missed one (group 2 covers those).
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note, blocked_day_is_missed)
values ('f1810000-0000-4000-8000-000000000001', false, false, false)
on conflict (space_id) do update set miss_reflection_note = false, miss_buddy_note = false, blocked_day_is_missed = false;
insert into public.memberships (space_id, user_id, created_at, role)
select 'f1810000-0000-4000-8000-000000000001', id, '2030-01-01 00:00+00',
       case when id = 'f1810000-0000-4000-8000-0000000000d1' then 'admin'::public.space_role else 'member'::public.space_role end
  from auth.users where id::text like 'f1810000-%';
insert into public.buddy_families (id, space_id, name) values
  ('f1810000-0000-4000-8000-000000000002', 'f1810000-0000-4000-8000-000000000001', 'F18 fictional family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('f1810000-0000-4000-8000-000000000001', 'f1810000-0000-4000-8000-000000000002',
   'f1810000-0000-4000-8000-0000000000a1', 'f1810000-0000-4000-8000-0000000000b1', 'buddy', '2030-01-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('f1810000-0000-4000-8000-000000000003', 'f1810000-0000-4000-8000-000000000001', 'f1810000-0000-4000-8000-0000000000a1',
   '2030-01-01', 'faith', 'F18 goal', 30, 'days');
-- A has two daily actions from 1 Jan.
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('f1810000-0000-4000-8000-0000000000e1', 'f1810000-0000-4000-8000-000000000001', 'f1810000-0000-4000-8000-0000000000a1',
   'f1810000-0000-4000-8000-000000000003', 'F18 action one', '2030-01-01'),
  ('f1810000-0000-4000-8000-0000000000e2', 'f1810000-0000-4000-8000-000000000001', 'f1810000-0000-4000-8000-0000000000a1',
   'f1810000-0000-4000-8000-000000000003', 'F18 action two', '2030-01-01');

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.coins(p_user text) returns integer language sql as $$
  select coalesce((select coins from public.member_stats where space_id = 'f1810000-0000-4000-8000-000000000001' and user_id = p_user::uuid), 0) $$;
create function pg_temp.net(p_user text, p_key text) returns integer language sql as $$
  select coalesce(sum(amount), 0)::int from public.coin_ledger
   where space_id = 'f1810000-0000-4000-8000-000000000001' and user_id = p_user::uuid
     and (key = p_key or key like p_key || ':c%') $$;
-- Reconstruction: what every day and buddy key should hold, from day_results alone.
create function pg_temp.reconstruction_errors() returns bigint language sql as $$
  with expected as (
    select r.user_id, 'day:' || r.day as key, case r.status when 'perfect' then 3 when 'met' then 1 else 0 end as target
      from public.day_results r where r.space_id = 'f1810000-0000-4000-8000-000000000001'
    union all
    select case when p.member_a = r.user_id then p.member_b else p.member_a end, 'buddy:' || r.user_id || ':' || r.day,
           case when r.status = 'perfect' then 1 else 0 end
      from public.day_results r
      join public.buddy_pairs p on p.space_id = r.space_id and p.kind = 'buddy' and r.user_id in (p.member_a, p.member_b)
       and p.started_on <= r.day and (p.ended_on is null or r.day < p.ended_on)
     where r.space_id = 'f1810000-0000-4000-8000-000000000001')
  select (select count(*) from expected e where pg_temp.net(e.user_id::text, e.key) <> e.target)
       + (select count(*) from public.member_stats m
           where m.space_id = 'f1810000-0000-4000-8000-000000000001'
             and m.coins <> (select coalesce(sum(amount), 0) from public.coin_ledger l
                              where l.space_id = m.space_id and l.user_id = m.user_id))
       + (select count(*) from public.member_stats m where m.space_id = 'f1810000-0000-4000-8000-000000000001' and m.coins < 0) $$;
-- Runs as the caller: how many balance rows an UPDATE reaches.
create function pg_temp.try_set_balance(p_user text, p_coins integer) returns integer language plpgsql as $$
declare n integer;
begin
  update public.member_stats set coins = p_coins where user_id = p_user::uuid;
  get diagnostics n = row_count;
  return n;
exception when insufficient_privilege then return 0;
end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---------------------------------------------------------------------------------------------
-- Authorisation
select ok(not has_function_privilege('authenticated', 'private.close_member_day(uuid,uuid,date)', 'execute')
      and not has_function_privilege('authenticated', 'private.settle(text,uuid,uuid,text,integer,text,date)', 'execute')
      and not has_function_privilege('anon', 'public.set_task_done(uuid,date,boolean,uuid,timestamptz,timestamptz)', 'execute'),
  'F18-G1 auth: members cannot call the day engine or settle; signed-out callers cannot tick');

-- A ticks both actions on 10 Jan (before the lock), then the day closes as the schedule does.
select set_config('wmt.test_now', '2030-01-10 12:00+00', true);
select pg_temp.as_user('f1810000-0000-4000-8000-0000000000a1');
select public.set_task_done('f1810000-0000-4000-8000-0000000000e1', '2030-01-10', true, 'f1810000-0000-4000-8000-0000000001a1');
select public.set_task_done('f1810000-0000-4000-8000-0000000000e2', '2030-01-10', true, 'f1810000-0000-4000-8000-0000000001a2');

-- B can't tick A's action, and no member can write the ledger or the balance directly.
select pg_temp.as_user('f1810000-0000-4000-8000-0000000000b1');
select throws_ok($$ select public.set_task_done('f1810000-0000-4000-8000-0000000000e1', '2030-01-10', false, gen_random_uuid()) $$,
  '42501', 'not_allowed', 'F18-G1 auth: the buddy cannot untick the member''s action to change her award');
select throws_ok($$ insert into public.coin_ledger (space_id, user_id, amount, reason, key)
                    values ('f1810000-0000-4000-8000-000000000001', 'f1810000-0000-4000-8000-0000000000b1', 50, 'self', 'self') $$,
  '42501', null, 'F18-G1 auth: a member cannot write a coin row for herself');
select is(pg_temp.try_set_balance('f1810000-0000-4000-8000-0000000000b1', 999), 0,
  'F18-G1 auth: a member cannot change her balance (no row updated)');
reset role;

select set_config('wmt.test_now', '2030-01-10 23:10+00', true);   -- AUD-01: the close runs soon after the 23:00 lock
select is(private.close_member_day('f1810000-0000-4000-8000-000000000001', 'f1810000-0000-4000-8000-0000000000a1', '2030-01-10'),
  'perfect'::public.day_status, 'F18-G1: the schedule closes A''s 10 Jan as perfect');
select is(pg_temp.net('f1810000-0000-4000-8000-0000000000a1', 'day:2030-01-10'), 3, 'F18-G1 award: A gets +3 for a perfect day');
select is(pg_temp.net('f1810000-0000-4000-8000-0000000000b1', 'buddy:f1810000-0000-4000-8000-0000000000a1:2030-01-10'), 1,
  'F18-G1 award: B gets +1 for her buddy''s perfect day');

-- Repeats: the schedule runs again, and the same tick replays from the offline queue.
select private.close_member_day('f1810000-0000-4000-8000-000000000001', 'f1810000-0000-4000-8000-0000000000a1', '2030-01-10');
select private.close_due_days(60);
select pg_temp.as_user('f1810000-0000-4000-8000-0000000000a1');
select public.set_task_done('f1810000-0000-4000-8000-0000000000e2', '2030-01-10', true, 'f1810000-0000-4000-8000-0000000001a2');
reset role;
select is((select count(*)::int from public.coin_ledger where space_id = 'f1810000-0000-4000-8000-000000000001'
            and key in ('day:2030-01-10', 'buddy:f1810000-0000-4000-8000-0000000000a1:2030-01-10')
             or key like 'day:2030-01-10:%' or key like 'buddy:f1810000-0000-4000-8000-0000000000a1:2030-01-10:%'), 2,
  'F18-G1 repeats: closing again, the full schedule and a replayed tick add no rows');
select is(pg_temp.coins('f1810000-0000-4000-8000-0000000000a1') || '/' || pg_temp.coins('f1810000-0000-4000-8000-0000000000b1'), '3/1',
  'F18-G1 repeats: balances unchanged (A 3, B 1)');
select is((select count(*)::int from public.audit_log where space_id = 'f1810000-0000-4000-8000-000000000001' and action = 'day.corrected'), 0,
  'F18-G1 repeats: no correction is recorded when nothing changed');

-- B spends her coin (seeded to 1 so the spend uses exactly the buddy coin): a debit she chose.
insert into public.coin_ledger (space_id, user_id, amount, reason, key)
values ('f1810000-0000-4000-8000-000000000001', 'f1810000-0000-4000-8000-0000000000b1', -1, 'F18 synthetic spend', 'f18-g1-spend');

-- Correction: an untick A made offline at 20:00 (before the 23:00 lock) syncs 40 minutes after the lock
-- (within AUD-01's 2 hours), so 10 Jan is 50%: missed, not perfect (DEC-22).
-- SYNC-LATER: an untick that reaches us after the lock can't make a counted day missed, so the member's own sync is refused;
-- the engine's correction path is still tested, with the untick written as a correction and the day judged again.
select set_config('wmt.test_now', '2030-01-10 23:40+00', true);
select pg_temp.as_user('f1810000-0000-4000-8000-0000000000a1');
select throws_ok($$ select public.set_task_done('f1810000-0000-4000-8000-0000000000e2', '2030-01-10', false, gen_random_uuid(), '2030-01-10 20:00+00') $$,
  'P0001', 'day_locked', 'SYNC-LATER: A''s late untick that would make 10 Jan missed is refused');
reset role;
alter table public.task_days disable trigger task_days_lock;
update public.task_days set done = false, ticked_at = '2030-01-10 20:00+00', mutation_id = 'f1810000-0000-4000-8000-0000000001a3'
 where task_id = 'f1810000-0000-4000-8000-0000000000e2' and day = '2030-01-10';
alter table public.task_days enable trigger task_days_lock;
select private.close_member_day('f1810000-0000-4000-8000-000000000001', 'f1810000-0000-4000-8000-0000000000a1', '2030-01-10');
select is((select status from public.day_results where user_id = 'f1810000-0000-4000-8000-0000000000a1' and day = '2030-01-10'),
  'missed'::public.day_status, 'F18-G1 correction: the late untick re-closes 10 Jan as missed');
select is(pg_temp.net('f1810000-0000-4000-8000-0000000000a1', 'day:2030-01-10'), 0, 'F18-G1 correction: A''s +3 is taken back (net 0)');
select is((select amount from public.coin_ledger where user_id = 'f1810000-0000-4000-8000-0000000000a1' and key = 'day:2030-01-10:c1'), -3,
  'F18-G1 correction: as a new -3 row keyed day:2030-01-10:c1 (the +3 row stays)');
select is(pg_temp.net('f1810000-0000-4000-8000-0000000000b1', 'buddy:f1810000-0000-4000-8000-0000000000a1:2030-01-10'), 0,
  'F18-G1 correction: B''s buddy coin is taken back (net 0)');
select is(pg_temp.coins('f1810000-0000-4000-8000-0000000000b1'), 0, 'F18-G1 no overdraft: B already spent it, so her balance stops at 0');
select is((select amount from public.coin_ledger where user_id = 'f1810000-0000-4000-8000-0000000000b1'
            and key = 'buddy:f1810000-0000-4000-8000-0000000000a1:2030-01-10:f1'), 1,
  'F18-G1 no overdraft: the spent coin is forgiven as its own +1 row');

-- Audit
select is((select details->>'from' || '>' || (details->>'to') from public.audit_log
            where space_id = 'f1810000-0000-4000-8000-000000000001' and action = 'day.corrected'),
  'perfect>missed', 'F18-G1 audit: the correction is audited (day.corrected, perfect to missed)');
select is((select (details->>'amount')::int from public.audit_log a join public.coin_ledger l on l.id = a.target_id
            where a.action = 'coins.forgiven' and l.user_id = 'f1810000-0000-4000-8000-0000000000b1'), 1,
  'F18-G1 audit: the forgiveness is audited and points at its ledger row');
select is((select count(*)::int from public.audit_log where space_id = 'f1810000-0000-4000-8000-000000000001'
            and action not in ('day.corrected', 'coins.forgiven')), 0,
  'F18-G1 audit: a first award writes no audit row; its record is day_results plus the day-keyed ledger row');

-- Restore: a re-tick A made offline at 21:00 syncs later, so 10 Jan is perfect again.
select set_config('wmt.test_now', '2030-01-11 00:10+00', true);   -- AUD-01: still within 2 hours of the lock
select pg_temp.as_user('f1810000-0000-4000-8000-0000000000a1');
select public.set_task_done('f1810000-0000-4000-8000-0000000000e2', '2030-01-10', true, 'f1810000-0000-4000-8000-0000000001a4', '2030-01-10 21:00+00');
reset role;
select is(pg_temp.net('f1810000-0000-4000-8000-0000000000a1', 'day:2030-01-10') || '/' ||
          pg_temp.net('f1810000-0000-4000-8000-0000000000b1', 'buddy:f1810000-0000-4000-8000-0000000000a1:2030-01-10'), '3/1',
  'F18-G1 restore: A is back to +3 and B to +1');
select is(pg_temp.coins('f1810000-0000-4000-8000-0000000000b1'), 0,
  'F18-G1 restore: B''s forgiven coin is offset, so she is not paid twice for the coin she spent');
select is((select count(*)::int from public.audit_log where space_id = 'f1810000-0000-4000-8000-000000000001' and action = 'day.corrected'), 2,
  'F18-G1 audit: the restore is audited too');

-- A met day (+1) for contrast, then a buddy change: the award follows the buddy on record that day.
select set_config('wmt.test_now', '2030-01-11 12:00+00', true);
select pg_temp.as_user('f1810000-0000-4000-8000-0000000000a1');
select public.set_task_done('f1810000-0000-4000-8000-0000000000e1', '2030-01-11', true, gen_random_uuid());
select public.set_task_done('f1810000-0000-4000-8000-0000000000e2', '2030-01-11', true, gen_random_uuid());
reset role;
update public.buddy_pairs set ended_on = '2030-01-12' where member_a = 'f1810000-0000-4000-8000-0000000000a1';
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('f1810000-0000-4000-8000-000000000001', 'f1810000-0000-4000-8000-000000000002',
   'f1810000-0000-4000-8000-0000000000a1', 'f1810000-0000-4000-8000-0000000000c1', 'buddy', '2030-01-12');
select set_config('wmt.test_now', '2030-01-12 23:30+00', true);
select is(private.close_member_day('f1810000-0000-4000-8000-000000000001', 'f1810000-0000-4000-8000-0000000000a1', '2030-01-11'),
  'perfect'::public.day_status, 'F18-G1: 11 Jan closes perfect');
select is(pg_temp.net('f1810000-0000-4000-8000-0000000000b1', 'buddy:f1810000-0000-4000-8000-0000000000a1:2030-01-11') || '/' ||
          pg_temp.net('f1810000-0000-4000-8000-0000000000c1', 'buddy:f1810000-0000-4000-8000-0000000000a1:2030-01-11'), '1/0',
  'F18-G1 buddy: the coin goes to the buddy on record that day (B), not the new buddy');

-- Reconstruction
select is(pg_temp.reconstruction_errors(), 0::bigint,
  'F18-G1 reconstruction: every day and buddy key nets to what day_results says, and every balance equals its ledger sum');
select is((select count(*)::int from public.coin_ledger l where l.space_id = 'f1810000-0000-4000-8000-000000000001'
            and (l.key like 'day:%' or l.key like 'buddy:%')
            and not exists (select 1 from public.day_results r where r.space_id = l.space_id and r.day = l.day
                             and r.user_id = case when l.key like 'day:%' then l.user_id else split_part(l.key, ':', 2)::uuid end)), 0,
  'F18-G1 reconstruction: every award or correction row traces to the day result that caused it');
select is((private.ledger_integrity('f1810000-0000-4000-8000-000000000001')->>'coin_mismatches')::int, 0,
  'F18-G1 reconstruction: the integrity check agrees');
-- The ledger cannot be edited after the fact.
select throws_ok($$ update public.coin_ledger set amount = 30 where key = 'day:2030-01-10' and space_id = 'f1810000-0000-4000-8000-000000000001' $$,
  null, null, 'F18-G1 reconstruction: ledger rows cannot be edited (append-only)');

select * from finish();
rollback;
