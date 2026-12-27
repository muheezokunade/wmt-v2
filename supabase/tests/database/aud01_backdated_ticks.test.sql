-- AUD-01 backdated ticks (re-audit, #27, 17 Dec). The proof: ticks sent 3 days later, stamped 21:00,
-- turned a missed day perfect, voided the note, added coins and used no voucher. Done when:
--   a tick stamped before the cutoff counts only if it syncs within 2 hours of that day's lock (SYNC-LATER, 27 Dec: 14 days,
--   the old app's rule, by Muheez's decision; the phone's own clock is checked in part B);
--   "overdue" is judged when the tick reaches us (rules_now()), not at the time the phone claims;
--   older days reopen only through I slept off.
-- Space S (WMT rules, I slept off on): u1 and u2 (Lagos) are buddies; u3 (Lagos) has nothing owed;
-- u4 (Lagos, nothing owed) moves to Honolulu after her day has closed (review, Claude 4).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(21);

insert into auth.users (id, email) values
  ('a0100000-0000-4000-8000-0000000000e1', 'aud01-u1@example.test'),
  ('a0100000-0000-4000-8000-0000000000e2', 'aud01-u2@example.test'),
  ('a0100000-0000-4000-8000-0000000000e3', 'aud01-u3@example.test'),
  ('a0100000-0000-4000-8000-0000000000e4', 'aud01-u4@example.test');
insert into public.spaces (id, slug, name) values ('a0100000-0000-4000-8000-0000000000a1', 'aud01', 'Backdated');
insert into public.space_settings (space_id, miss_pledge_kobo, slept_off) values ('a0100000-0000-4000-8000-0000000000a1', 500000, true);
insert into public.memberships (space_id, user_id, role, created_at) values
  ('a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000e1', 'member', '2027-03-01 06:00+00'),
  ('a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000e2', 'member', '2027-03-01 06:00+00'),
  ('a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000e3', 'member', '2027-03-01 06:00+00'),
  ('a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000e4', 'member', '2027-03-01 06:00+00');
insert into public.buddy_families (id, space_id, name) values
  ('a0100000-0000-4000-8000-0000000000f1', 'a0100000-0000-4000-8000-0000000000a1', 'Backdated family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000f1',
   'a0100000-0000-4000-8000-0000000000e1', 'a0100000-0000-4000-8000-0000000000e2', 'buddy', '2027-03-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('a0100000-0000-4000-8000-0000000000b1', 'a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000e1', '2027-03-01', 'faith', 'Salah', 150, 'prayers'),
  ('a0100000-0000-4000-8000-0000000000b3', 'a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000e3', '2027-03-01', 'faith', 'Salah', 150, 'prayers'),
  ('a0100000-0000-4000-8000-0000000000b4', 'a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000e4', '2027-03-01', 'faith', 'Salah', 150, 'prayers');
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from) values
  ('a0100000-0000-4000-8000-0000000000c1', 'a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000e1', 'a0100000-0000-4000-8000-0000000000b1', 'Fajr', true, '2027-03-10'),
  ('a0100000-0000-4000-8000-0000000000c2', 'a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000e1', 'a0100000-0000-4000-8000-0000000000b1', 'Quran', false, '2027-03-10'),
  ('a0100000-0000-4000-8000-0000000000c3', 'a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000e3', 'a0100000-0000-4000-8000-0000000000b3', 'Fajr', true, '2027-03-10'),
  ('a0100000-0000-4000-8000-0000000000c4', 'a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000e4', 'a0100000-0000-4000-8000-0000000000b4', 'Fajr', true, '2027-03-10');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
-- A tick as the phone's offline queue sends it: with the time the phone says it was made.
create function pg_temp.tick_at(p_task text, p_day text, p_ticked_at text) returns jsonb language sql as $$
  select public.set_task_done(p_task::uuid, p_day::date, true, gen_random_uuid(), p_ticked_at::timestamptz, private.rules_now())  -- SYNC-LATER part B: the phone's clock is right
$$;
create function pg_temp.status(p_user text, p_day text) returns text language sql as $$
  select status::text from public.day_results where user_id = p_user::uuid and day = p_day::date
$$;
create function pg_temp.day_coins(p_user text, p_day text) returns int language sql as $$
  select coalesce(sum(amount), 0)::int from public.coin_ledger where user_id = p_user::uuid and key like 'day:' || p_day || '%'
$$;

-- 10 March: nobody ticks. Lagos locks at 23:00 (22:00 UTC); the closer runs at 22:05 UTC ------------
select pg_temp.at('2027-03-10 22:05+00');
select private.close_member_day('a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000e1', '2027-03-10');
select private.close_member_day('a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000e3', '2027-03-10');
select private.close_member_day('a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000e4', '2027-03-10');
select is(pg_temp.status('a0100000-0000-4000-8000-0000000000e1', '2027-03-10'), 'missed', 'AUD-01: u1''s 10th closes as missed');
-- u3 has nothing owed (her items were confirmed), so only the lock can refuse her ticks.
update public.miss_items set status = 'confirmed', submitted_at = '2027-03-10 22:10+00', confirmed_at = '2027-03-10 22:10+00'
 where member_id in ('a0100000-0000-4000-8000-0000000000e3', 'a0100000-0000-4000-8000-0000000000e4');

-- Within 2 hours of the lock: a tick made before the cutoff still counts (DEC-22's offline case) ----
select pg_temp.at('2027-03-10 23:55+00');
select pg_temp.act_as('a0100000-0000-4000-8000-0000000000e3');
select is(pg_temp.tick_at('a0100000-0000-4000-8000-0000000000c3', '2027-03-10', '2027-03-10 20:00+00') ->> 'done', '1',
  'AUD-01: a tick stamped 21:00 that syncs 1h55m after the lock still counts');
reset role;
select is(pg_temp.status('a0100000-0000-4000-8000-0000000000e3', '2027-03-10'), 'perfect',
  'AUD-01: and the day is worked out again with it');

-- Just past 2 hours: SYNC-LATER, it counts now ------------------------------------------------------
select pg_temp.at('2027-03-11 00:01+00');
select pg_temp.act_as('a0100000-0000-4000-8000-0000000000e1');
select lives_ok($$ select pg_temp.tick_at('a0100000-0000-4000-8000-0000000000c2', '2027-03-10', '2027-03-10 20:00+00') $$,
  'SYNC-LATER: a tick stamped 21:00 that syncs 2h01m after the lock counts (her Fajr, a must, is still undone)');
-- A time after the cutoff was never believed.
select throws_ok($$ select pg_temp.tick_at('a0100000-0000-4000-8000-0000000000c2', '2027-03-10', '2027-03-10 22:30+00') $$,
  'P0001', 'day_locked', 'AUD-01: a tick stamped after the cutoff is refused, as before');
reset role;

-- The re-audit's proof, moved to the new limit: 3 days later now counts; 14 days and a minute after the lock doesn't ----
select pg_temp.at('2027-03-13 10:00+00');
select pg_temp.act_as('a0100000-0000-4000-8000-0000000000e3');
select lives_ok($$ select pg_temp.tick_at('a0100000-0000-4000-8000-0000000000c3', '2027-03-11', '2027-03-11 20:00+00') $$,
  'SYNC-LATER: with nothing owed, a tick sent 3 days later stamped 21:00 counts');
select pg_temp.at('2027-03-24 22:01+00');
select pg_temp.act_as('a0100000-0000-4000-8000-0000000000e1');
select throws_ok($$ select pg_temp.tick_at('a0100000-0000-4000-8000-0000000000c1', '2027-03-10', '2027-03-10 20:00+00') $$,
  'P0001', 'day_locked', 'SYNC-LATER: u1''s tick sent 14 days and a minute after the lock, stamped 21:00, is refused');
select throws_ok($$ select pg_temp.tick_at('a0100000-0000-4000-8000-0000000000c2', '2027-03-10', '2027-03-10 20:30+00') $$,
  'P0001', 'day_locked', 'SYNC-LATER: and so is her second');
reset role;
select is(pg_temp.status('a0100000-0000-4000-8000-0000000000e1', '2027-03-10'), 'missed', 'AUD-01: the missed day stays missed');
select is((select count(*)::int from public.miss_items
            where member_id = 'a0100000-0000-4000-8000-0000000000e1' and day = '2027-03-10' and status = 'void'),
  0, 'AUD-01: none of her missed-day items is voided');
select is(pg_temp.day_coins('a0100000-0000-4000-8000-0000000000e1', '2027-03-10'), 0, 'AUD-01: no coins are added for the day');
select is((select count(*)::int from public.slept_off_uses where user_id = 'a0100000-0000-4000-8000-0000000000e1'), 0,
  'AUD-01: and no voucher was used');

-- "Overdue" is judged when the tick arrives, not when the phone says it was made ---------------------
-- u1's items from the 10th are due before 13 March. A tick on the 12th stamped before they fell due
-- used to slip past the block (and the 2-hour window alone would allow the 12th's own ticks until 01:00 on the 13th).
select pg_temp.at('2027-03-12 21:30+00');
select ok((select min(due_at) from public.miss_items where member_id = 'a0100000-0000-4000-8000-0000000000e1' and day = '2027-03-10' and status = 'open')
          < '2027-03-12 08:00+00', 'AUD-01: (setup) her items fell due before 08:00 UTC on the 12th');
select pg_temp.act_as('a0100000-0000-4000-8000-0000000000e1');
select throws_ok($$ select pg_temp.tick_at('a0100000-0000-4000-8000-0000000000c1', '2027-03-12',
                     (select (min(due_at) - interval '1 minute')::text from public.miss_items
                       where member_id = 'a0100000-0000-4000-8000-0000000000e1' and day = '2027-03-10')) $$,
  'P0001', 'ticking_blocked', 'AUD-01: a tick stamped a minute before her items fell due is still blocked once they are overdue');
-- SYNC-LATER: once the 12th has locked, the same tick isn't refused for what's overdue, but the 12th was blocked at its lock,
-- so it closes as missed all the same (DEC-21).
select pg_temp.at('2027-03-12 22:30+00');
select lives_ok($$ select pg_temp.tick_at('a0100000-0000-4000-8000-0000000000c1', '2027-03-12',
                     (select (min(due_at) - interval '1 minute')::text from public.miss_items
                       where member_id = 'a0100000-0000-4000-8000-0000000000e1' and day = '2027-03-10')) $$,
  'SYNC-LATER: after the 12th''s lock, the tick is taken');
reset role;
select is(pg_temp.status('a0100000-0000-4000-8000-0000000000e1', '2027-03-12'), 'missed', 'SYNC-LATER: and the blocked 12th is missed');

-- A time-zone change after the lock doesn't move it (review, Claude 4) ------------------------------
-- u4's 10th closed as missed at 22:05 UTC. She then moves to Honolulu, where the 10th locks at 09:00 UTC
-- on the 11th. At 10:30 UTC, 12h30 after her real lock, she syncs a tick stamped 08:50 UTC.
select pg_temp.at('2027-03-11 10:30+00');
update public.profiles set time_zone = 'Pacific/Honolulu', time_zone_next = null, time_zone_from = null
 where id = 'a0100000-0000-4000-8000-0000000000e4';
select is(private.lock_at('a0100000-0000-4000-8000-0000000000a1', 'a0100000-0000-4000-8000-0000000000e4', '2027-03-10'),
  '2027-03-11 09:00+00'::timestamptz, 'AUD-01: (setup) in Honolulu her 10th would now lock at 09:00 UTC on the 11th');
select pg_temp.act_as('a0100000-0000-4000-8000-0000000000e4');
select throws_ok($$ select pg_temp.tick_at('a0100000-0000-4000-8000-0000000000c4', '2027-03-10', '2027-03-11 08:50+00') $$,
  'P0001', 'day_locked', 'AUD-01: after moving west, a tick 12h30 after her real lock is still refused');
reset role;
select is(pg_temp.status('a0100000-0000-4000-8000-0000000000e4', '2027-03-10'), 'missed',
  'AUD-01: and her 10th stays missed');

-- Older days reopen only through I slept off -----------------------------------------------------
select pg_temp.at('2027-03-13 10:00+00');
select pg_temp.act_as('a0100000-0000-4000-8000-0000000000e1');
select is(public.use_slept_off('a0100000-0000-4000-8000-0000000000a1', '2027-03-10') ->> 'day', '2027-03-10',
  'AUD-01: (setup) she uses I slept off for the 10th');
select is(public.set_task_done('a0100000-0000-4000-8000-0000000000c1', '2027-03-10', true, gen_random_uuid(), null) ->> 'done', '2',
  'AUD-01: and a tick on the 10th counts again, through the voucher (with her Quran, which reached us at 00:01)');
reset role;

select * from finish();
rollback;
