-- D-03: the day engine. Done when: lock, 80%, 100%, non-negotiable miss, leave, double run and
-- midnight lock all pass. Also: free days, late offline ticks (DEC-22) and their 14-day limit,
-- the buddy coin, the streak, the ledgers, who sees and writes what, and the one-minute schedule.
--
-- Space E: WMT rules (23:00 lock, 80%, a missed MUST fails the day). u1 is in Lagos (UTC+1), so
-- her day locks at 22:00 UTC; u2 is her buddy; u3 is another member. Space M locks at midnight;
-- u4 is on UTC. The rules' clock is set with wmt.test_now. Every check looks only at this test's
-- own members, so it also passes on a restored copy of staging (F-09).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(48);

insert into auth.users (id, email) values
  ('d3000000-0000-4000-8000-0000000000e1', 'd3-u1@example.test'),
  ('d3000000-0000-4000-8000-0000000000e2', 'd3-u2@example.test'),
  ('d3000000-0000-4000-8000-0000000000e3', 'd3-u3@example.test'),
  ('d3000000-0000-4000-8000-0000000000e4', 'd3-u4@example.test');
update public.profiles set gender = 'sister'
 where id in ('d3000000-0000-4000-8000-0000000000e1', 'd3000000-0000-4000-8000-0000000000e2');
update public.profiles set time_zone = 'UTC' where id = 'd3000000-0000-4000-8000-0000000000e4';

insert into public.spaces (id, slug, name) values
  ('d3000000-0000-4000-8000-0000000000a1', 'd3-engine', 'Engine'),
  ('d3000000-0000-4000-8000-0000000000a2', 'd3-midnight', 'Midnight');
-- The engine's scoring alone: this Space asks for no missed-day items and doesn't block (D-05 has its own test).
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note, blocked_day_is_missed)
values ('d3000000-0000-4000-8000-0000000000a1', false, false, false);
insert into public.space_settings (space_id, lock_time) values ('d3000000-0000-4000-8000-0000000000a2', '00:00');
insert into public.memberships (space_id, user_id, created_at) values
  ('d3000000-0000-4000-8000-0000000000a1', 'd3000000-0000-4000-8000-0000000000e1', '2027-03-09 12:00+00'),
  ('d3000000-0000-4000-8000-0000000000a1', 'd3000000-0000-4000-8000-0000000000e2', '2027-03-09 12:00+00'),
  ('d3000000-0000-4000-8000-0000000000a1', 'd3000000-0000-4000-8000-0000000000e3', '2027-03-09 12:00+00'),
  ('d3000000-0000-4000-8000-0000000000a2', 'd3000000-0000-4000-8000-0000000000e4', '2027-03-09 12:00+00');

insert into public.buddy_families (id, space_id, name) values
  ('d3000000-0000-4000-8000-0000000000f1', 'd3000000-0000-4000-8000-0000000000a1', 'Engine family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('d3000000-0000-4000-8000-0000000000a1', 'd3000000-0000-4000-8000-0000000000f1',
   'd3000000-0000-4000-8000-0000000000e1', 'd3000000-0000-4000-8000-0000000000e2', 'buddy', '2027-03-01');

-- u1: one March goal with five daily actions from the 10th; t1 is a MUST. u4: one action.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('d3000000-0000-4000-8000-0000000000b1', 'd3000000-0000-4000-8000-0000000000a1', 'd3000000-0000-4000-8000-0000000000e1',
   '2027-03-01', 'faith', 'Pray all five on time', 150, 'prayers'),
  ('d3000000-0000-4000-8000-0000000000b4', 'd3000000-0000-4000-8000-0000000000a2', 'd3000000-0000-4000-8000-0000000000e4',
   '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from)
select ('d3000000-0000-4000-8000-0000000000c' || n)::uuid, 'd3000000-0000-4000-8000-0000000000a1',
       'd3000000-0000-4000-8000-0000000000e1', 'd3000000-0000-4000-8000-0000000000b1', 'Action ' || n, n = 1, '2027-03-10'
  from generate_series(1, 5) n;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('d3000000-0000-4000-8000-0000000000d1', 'd3000000-0000-4000-8000-0000000000a2', 'd3000000-0000-4000-8000-0000000000e4',
   'd3000000-0000-4000-8000-0000000000b4', 'Walk 20 minutes', '2027-03-10');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
-- Drain only the two synthetic Spaces. The production tick remains globally bounded.
create function pg_temp.drain_fixture_day_closes() returns integer
language plpgsql as $$
declare
  v_at timestamptz := private.rules_now();
  v_space uuid;
  v_report jsonb;
  v_batch integer;
  v_closed integer := 0;
  v_drained boolean;
begin
  foreach v_space in array array[
    'd3000000-0000-4000-8000-0000000000a1'::uuid,
    'd3000000-0000-4000-8000-0000000000a2'::uuid
  ] loop
    v_drained := false;
    -- At most one day per member per pass, 60 candidate days plus an empty pass.
    for v_pass in 1..61 loop
      perform private.enqueue_day_closes(v_at, 60, 500, v_space);
      v_report := private.process_day_close_batch(v_at, 500, v_space);
      if (v_report->>'failed')::int <> 0 or (v_report->>'skipped')::int <> 0 then
        raise exception 'Unexpected failure or skip in D-03 fixture Space %', v_space;
      end if;
      v_batch := (v_report->>'closed')::int;
      if v_batch = 0 then
        v_drained := true;
        exit;
      end if;
      v_closed := v_closed + v_batch;
    end loop;
    if not v_drained then
      raise exception 'D-03 fixture Space % did not drain within the bounded test loop', v_space;
    end if;
  end loop;
  return v_closed;
end $$;
-- u1 ticks action n on p_day (as herself), optionally with an offline tap time.
create function pg_temp.tick(p_n int, p_day text, p_done boolean default true, p_at text default null) returns jsonb
language sql as $$
  select public.set_task_done(('d3000000-0000-4000-8000-0000000000c' || p_n)::uuid, p_day::date, p_done,
                              gen_random_uuid(), p_at::timestamptz)
$$;
create function pg_temp.result(p_user text, p_day text) returns text language sql as $$
  select status::text from public.day_results where user_id = p_user::uuid and day = p_day::date
$$;
create function pg_temp.coins(p_user text) returns integer language sql as $$
  select coalesce(sum(amount), 0)::int from public.coin_ledger where user_id = p_user::uuid
$$;
create function pg_temp.xp(p_user text) returns integer language sql as $$
  select coalesce(sum(amount), 0)::int from public.xp_ledger where user_id = p_user::uuid
$$;

-- 10 March: 4 of 5 by the cutoff (80%) ----------------------------------------------------
select pg_temp.at('2027-03-10 21:59+00');   -- 22:59 in Lagos
select pg_temp.act_as('d3000000-0000-4000-8000-0000000000e1');
select pg_temp.tick(n, '2027-03-10') from generate_series(1, 4) n;
select is(pg_temp.tick(4, '2027-03-10') ->> 'pct', '80', 'ticking returns the day''s progress (4 of 5: 80%)');
select throws_ok($$ select pg_temp.tick(1, '2027-03-11') $$, 'P0001', 'day_not_started', 'tomorrow can''t be ticked yet');
select throws_ok($$ select pg_temp.tick(1, '2027-02-28') $$, 'P0001', 'task_not_on_day', 'an action only counts in its goal''s month');
select throws_ok($$ insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
                    values ('d3000000-0000-4000-8000-0000000000a1', 'd3000000-0000-4000-8000-0000000000c5',
                            'd3000000-0000-4000-8000-0000000000e1', '2027-03-10', true, now(), gen_random_uuid()) $$,
  '42501', null, 'members can''t write ticks directly, only through set_task_done');

-- The lock: 23:00 her time.
select pg_temp.at('2027-03-10 22:00+00');
select throws_ok($$ select pg_temp.tick(5, '2027-03-10') $$, 'P0001', 'day_locked', 'at 23:00 her time the day is locked');
select throws_ok($$ select pg_temp.tick(1, '2027-03-10', false) $$, 'P0001', 'day_locked', 'nor can a tick be taken back');
reset role;

select throws_ok($$ insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
                    values ('d3000000-0000-4000-8000-0000000000a1', 'd3000000-0000-4000-8000-0000000000c5',
                            'd3000000-0000-4000-8000-0000000000e1', '2027-03-10', true, '2027-03-10 22:00+00', gen_random_uuid()) $$,
  'P0001', 'day_locked', 'the lock holds for anyone, even the database owner');

select pg_temp.at('2027-03-10 22:05+00');
select ok(pg_temp.drain_fixture_day_closes() >= 1, 'the bounded queue closes the fixture day once it has locked');
select results_eq(
  $$ select status::text, tasks_done::int, tasks_total::int, pct::int from public.day_results
      where user_id = 'd3000000-0000-4000-8000-0000000000e1' and day = '2027-03-10' $$,
  $$ values ('met', 4, 5, 80) $$, '80% is on track (met)');
select is(pg_temp.coins('d3000000-0000-4000-8000-0000000000e1'), 1, 'a met day earns 1 coin');
select is(pg_temp.xp('d3000000-0000-4000-8000-0000000000e1'), 10, 'and 10 XP');
select is(pg_temp.coins('d3000000-0000-4000-8000-0000000000e2'), 0, 'the buddy earns nothing for a met day');
select is(pg_temp.result('d3000000-0000-4000-8000-0000000000e3', '2027-03-10'), 'no_tasks',
  'a member with no actions that day gets no_tasks (no miss, no award)');

-- Double run: nothing changes.
select pg_temp.drain_fixture_day_closes();
select private.close_member_day('d3000000-0000-4000-8000-0000000000a1', 'd3000000-0000-4000-8000-0000000000e1', '2027-03-10');
select is((select count(*)::int from public.coin_ledger where user_id = 'd3000000-0000-4000-8000-0000000000e1'), 1,
  'running the close again adds no ledger rows');
select is((select count(*)::int from public.day_results where user_id = 'd3000000-0000-4000-8000-0000000000e1'), 2,
  'nor results (her joining day, the 9th, and the 10th)');
select is((select corrected_at from public.day_results
            where user_id = 'd3000000-0000-4000-8000-0000000000e1' and day = '2027-03-10'), null,
  'and the day isn''t marked corrected');

-- Midnight lock (Space M, u4 on UTC) ----------------------------------------------------------
select pg_temp.at('2027-03-10 23:59:59+00');
select pg_temp.act_as('d3000000-0000-4000-8000-0000000000e4');
select lives_ok($$ select public.set_task_done('d3000000-0000-4000-8000-0000000000d1', '2027-03-10', true, gen_random_uuid()) $$,
  'with a midnight lock, 23:59:59 still counts');
select pg_temp.at('2027-03-11 00:00+00');
select throws_ok($$ select public.set_task_done('d3000000-0000-4000-8000-0000000000d1', '2027-03-10', false, gen_random_uuid()) $$,
  'P0001', 'day_locked', 'at midnight the day before is locked');
select lives_ok($$ select public.set_task_done('d3000000-0000-4000-8000-0000000000d1', '2027-03-11', true, gen_random_uuid()) $$,
  'and the new day can be ticked');
reset role;
select pg_temp.at('2027-03-11 00:15+00');
select pg_temp.drain_fixture_day_closes();
select results_eq(
  $$ select day, status::text from public.day_results where user_id = 'd3000000-0000-4000-8000-0000000000e4' order by day $$,
  $$ values ('2027-03-09'::date, 'no_tasks'), ('2027-03-10'::date, 'perfect') $$,
  'the 00:15 run closes the 10th (and the joining day), not the 11th');

-- 11 March, 00:55 Lagos: a tick made offline before the cutoff syncs late, within 2 hours (DEC-22, AUD-01)
select pg_temp.at('2027-03-10 23:55+00');
select pg_temp.act_as('d3000000-0000-4000-8000-0000000000e1');
select is(pg_temp.tick(5, '2027-03-10', true, '2027-03-10 21:30+00') ->> 'pct', '100',
  'an offline tick made before the cutoff is accepted when it syncs within 2 hours');
select throws_ok($$ select pg_temp.tick(1, '2027-03-10', false, '2027-03-10 22:30+00') $$, 'P0001', 'day_locked',
  'but one made after the cutoff is not');
reset role;
select results_eq(
  $$ select status::text, corrected_at is not null from public.day_results
      where user_id = 'd3000000-0000-4000-8000-0000000000e1' and day = '2027-03-10' $$,
  $$ values ('perfect', true) $$, 'the closed day is scored again: perfect, marked corrected');
select results_eq(
  $$ select key, amount from public.coin_ledger where user_id = 'd3000000-0000-4000-8000-0000000000e1' order by created_at, key $$,
  $$ values ('day:2027-03-10', 1), ('day:2027-03-10:c1', 2) $$,
  'coins are corrected with a new row for the difference, never an edit (1 + 2 = 3)');
select is(pg_temp.xp('d3000000-0000-4000-8000-0000000000e1'), 20, 'XP becomes 20 (perfect, not 10 + 20)');
select is(pg_temp.coins('d3000000-0000-4000-8000-0000000000e2'), 1, 'her buddy gets +1 for her perfect day');
select ok(exists (select 1 from public.audit_log where action = 'day.corrected'
                   and target_id = 'd3000000-0000-4000-8000-0000000000e1' and details ->> 'day' = '2027-03-10'),
  'the correction is in the audit log');

-- 11 March: 4 of 5 but the MUST missed ------------------------------------------------------
select pg_temp.act_as('d3000000-0000-4000-8000-0000000000e1');
select pg_temp.tick(n, '2027-03-11') from generate_series(2, 5) n;
reset role;
select pg_temp.at('2027-03-11 22:00+00');
select is(private.close_member_day('d3000000-0000-4000-8000-0000000000a1', 'd3000000-0000-4000-8000-0000000000e1', '2027-03-11')::text,
  'missed', 'missing a non-negotiable fails the day, even at 80%');
select is(pg_temp.coins('d3000000-0000-4000-8000-0000000000e1'), 3, 'a missed day earns no coins');
select is((select streak from public.member_stats where user_id = 'd3000000-0000-4000-8000-0000000000e1'), 0,
  'and ends the streak');

-- 12 March: 100% ------------------------------------------------------------------------------
select pg_temp.at('2027-03-12 12:00+00');
select pg_temp.act_as('d3000000-0000-4000-8000-0000000000e1');
select pg_temp.tick(n, '2027-03-12') from generate_series(1, 5) n;
reset role;
select pg_temp.at('2027-03-12 22:00+00');
select is(private.close_member_day('d3000000-0000-4000-8000-0000000000a1', 'd3000000-0000-4000-8000-0000000000e1', '2027-03-12')::text,
  'perfect', '5 of 5 is a perfect day');
select is(pg_temp.coins('d3000000-0000-4000-8000-0000000000e1'), 6, 'a perfect day earns 3 coins (never 1 + 3)');
select is(pg_temp.xp('d3000000-0000-4000-8000-0000000000e1'), 40, 'and 20 XP');
select ok(exists (select 1 from public.coin_ledger where user_id = 'd3000000-0000-4000-8000-0000000000e2'
                   and key = 'buddy:d3000000-0000-4000-8000-0000000000e1:2027-03-12'),
  'the buddy''s coin has its own key per member and day');
select is((select streak from public.member_stats where user_id = 'd3000000-0000-4000-8000-0000000000e1'), 1,
  'the streak starts again');

-- 13 March: leave; 14 March: a free day -------------------------------------------------------
insert into public.leave_days (space_id, user_id, day) values
  ('d3000000-0000-4000-8000-0000000000a1', 'd3000000-0000-4000-8000-0000000000e1', '2027-03-13');
insert into public.free_days (space_id, day, reason) values ('d3000000-0000-4000-8000-0000000000a1', '2027-03-14', 'Test holiday');
select pg_temp.at('2027-03-14 22:00+00');
select pg_temp.drain_fixture_day_closes();
select is(pg_temp.result('d3000000-0000-4000-8000-0000000000e1', '2027-03-13'), 'leave',
  'a booked leave day is leave, though nothing was ticked');
select is(pg_temp.result('d3000000-0000-4000-8000-0000000000e1', '2027-03-14'), 'free', 'a free day is free for everyone');
select is(pg_temp.coins('d3000000-0000-4000-8000-0000000000e1'), 6, 'leave and free days earn nothing');
select is((select streak from public.member_stats where user_id = 'd3000000-0000-4000-8000-0000000000e1'), 1,
  'and protect the streak');

-- 15 March: 3 of 5 (60%) --------------------------------------------------------------------
select pg_temp.at('2027-03-15 12:00+00');
select pg_temp.act_as('d3000000-0000-4000-8000-0000000000e1');
select pg_temp.tick(n, '2027-03-15') from generate_series(1, 3) n;
reset role;
select pg_temp.at('2027-03-15 22:00+00');
select is(private.close_member_day('d3000000-0000-4000-8000-0000000000a1', 'd3000000-0000-4000-8000-0000000000e1', '2027-03-15')::text,
  'missed', 'under 80% is a missed day');

-- 14 days on, a late tick is refused (DEC-22) ----------------------------------------------
select pg_temp.at('2027-03-25 22:00+00');
select pg_temp.act_as('d3000000-0000-4000-8000-0000000000e1');
select throws_ok($$ select pg_temp.tick(1, '2027-03-11', true, '2027-03-11 12:00+00') $$, 'P0001', 'day_locked',
  'an offline tick syncs for up to 14 days, not more');

-- Who sees what ---------------------------------------------------------------------------
select is((select count(*)::int from public.day_results where day between '2027-03-10' and '2027-03-15'), 6,
  'she sees her own results');
select is((select coins from public.member_stats where user_id = 'd3000000-0000-4000-8000-0000000000e1'), 6,
  'and her balance, kept in step with the ledger');
select throws_ok($$ select private.close_member_day('d3000000-0000-4000-8000-0000000000a1', 'd3000000-0000-4000-8000-0000000000e1', '2027-03-16') $$,
  '42501', null, 'members can''t close days');
select throws_ok($$ insert into public.coin_ledger (space_id, user_id, amount, reason, key)
                    values ('d3000000-0000-4000-8000-0000000000a1', 'd3000000-0000-4000-8000-0000000000e1', 100, 'free money', 'x') $$,
  '42501', null, 'or award themselves coins');
reset role;
select pg_temp.act_as('d3000000-0000-4000-8000-0000000000e3');
select is_empty($$ select 1 from public.day_results where user_id = 'd3000000-0000-4000-8000-0000000000e1' $$,
  'another member doesn''t see her results (no shared family, no consent)');
reset role;
select throws_ok($$ update public.coin_ledger set amount = 100 where user_id = 'd3000000-0000-4000-8000-0000000000e1' $$,
  '42501', null, 'the ledger is append-only, even for the database owner');

-- The schedule ------------------------------------------------------------------------------
select results_eq($$ select schedule, command from cron.job where jobname = 'wmt-close-due-days' $$,
  $$ values ('* * * * *'::text, 'select private.run_job(''wmt-close-due-days'');'::text) $$,
  'pg_cron closes due days every minute');

select * from finish();
rollback;
