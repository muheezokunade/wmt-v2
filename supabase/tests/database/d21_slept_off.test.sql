-- D-21 "I slept off" (Reviewer, #27, 17 Dec). Done when: one voucher per member per calendar month
-- (the month of use, no carry-over) reopens one missed day; the day is worked out again in full as a
-- normal day (status, coins, XP, buddy coin, streak); the day's missed-day items stay as they are and
-- are voided only if the day ends above 80% (D-21b, supabase/tests/database/d21b_slept_off_above_80.test.sql); the buddy is told; owners and admins see every use; leave, paused, free, pardoned,
-- blocked and pardon-pending days are refused; the Space switch decides; RLS keeps uses private.
-- The two-taps-at-once race is supabase/tests/d21_slept_off_race_local.sh (two real sessions).
-- Space S (WMT rules, the switch on): u1 and u2 (Lagos) are buddies; u3 is an admin.
-- Space O has the switch off; u4 is in it.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(45);

insert into auth.users (id, email) values
  ('d2100000-0000-4000-8000-0000000000e1', 'd21-u1@example.test'),
  ('d2100000-0000-4000-8000-0000000000e2', 'd21-u2@example.test'),
  ('d2100000-0000-4000-8000-0000000000e3', 'd21-admin@example.test'),
  ('d2100000-0000-4000-8000-0000000000e4', 'd21-u4@example.test');
update public.profiles set first_name = 'Aisha', gender = 'sister' where id = 'd2100000-0000-4000-8000-0000000000e1';
update public.profiles set first_name = 'Maryam', gender = 'sister' where id = 'd2100000-0000-4000-8000-0000000000e2';

insert into public.spaces (id, slug, name) values
  ('d2100000-0000-4000-8000-0000000000a1', 'd21-slept', 'Slept off'),
  ('d2100000-0000-4000-8000-0000000000a2', 'd21-off', 'Switch off');
insert into public.space_settings (space_id, miss_pledge_kobo, slept_off) values ('d2100000-0000-4000-8000-0000000000a1', 500000, true);
insert into public.space_settings (space_id, slept_off) values ('d2100000-0000-4000-8000-0000000000a2', false);
insert into public.memberships (space_id, user_id, role, created_at) values
  ('d2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e1', 'member', '2027-03-01 06:00+00'),
  ('d2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e2', 'member', '2027-03-01 06:00+00'),
  ('d2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e3', 'admin', '2027-03-01 06:00+00'),
  ('d2100000-0000-4000-8000-0000000000a2', 'd2100000-0000-4000-8000-0000000000e4', 'member', '2027-03-01 06:00+00');
insert into public.buddy_families (id, space_id, name) values
  ('d2100000-0000-4000-8000-0000000000f1', 'd2100000-0000-4000-8000-0000000000a1', 'Slept family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('d2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000f1',
   'd2100000-0000-4000-8000-0000000000e1', 'd2100000-0000-4000-8000-0000000000e2', 'buddy', '2027-03-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('d2100000-0000-4000-8000-0000000000b1', 'd2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e1', '2027-03-01', 'faith', 'Salah', 150, 'prayers');
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from) values
  ('d2100000-0000-4000-8000-0000000000c1', 'd2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e1', 'd2100000-0000-4000-8000-0000000000b1', 'Fajr', true, '2027-03-10'),
  ('d2100000-0000-4000-8000-0000000000c2', 'd2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e1', 'd2100000-0000-4000-8000-0000000000b1', 'Quran', false, '2027-03-10');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.tick(p_task text, p_day text, p_done boolean default true) returns jsonb language sql as $$
  select public.set_task_done(p_task::uuid, p_day::date, p_done, gen_random_uuid(), null)
$$;
create function pg_temp.coins(p_user text, p_key text) returns int language sql as $$
  select coalesce(sum(amount), 0)::int from public.coin_ledger where user_id = p_user::uuid and key like p_key || '%'
$$;
create function pg_temp.xp(p_user text, p_key text) returns int language sql as $$
  select coalesce(sum(amount), 0)::int from public.xp_ledger where user_id = p_user::uuid and key like p_key || '%'
$$;
create function pg_temp.status(p_user text, p_day text) returns text language sql as $$
  select status::text from public.day_results where user_id = p_user::uuid and day = p_day::date
$$;

-- The switch --------------------------------------------------------------------------------
select ok((select s.slept_off from public.space_settings s join public.spaces sp on sp.id = s.space_id where sp.slug = 'wmt'),
  'D-21: the switch is on for WMT');
select is((select slept_off from public.space_settings where space_id = 'd2100000-0000-4000-8000-0000000000a2'), false,
  'D-21: and off for a Space that has not turned it on');

-- 10 March: u1 ticks nothing; the day closes as missed --------------------------------------
select pg_temp.at('2027-03-10 22:05+00');
select is(private.close_member_day('d2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e1', '2027-03-10')::text,
  'missed', 'D-21: u1''s 10th is missed');
select is((select count(*)::int from public.miss_items where member_id = 'd2100000-0000-4000-8000-0000000000e1' and day = '2027-03-10' and status = 'open'),
  3, 'D-21: it asks for her note, her buddy''s note and a donation');

-- 11 March, 10am: she says she slept off ------------------------------------------------------
select pg_temp.at('2027-03-11 09:00+00');
select pg_temp.act_as('d2100000-0000-4000-8000-0000000000e1');
select is(public.slept_off_state('d2100000-0000-4000-8000-0000000000a1') - 'month',
  '{"enabled": true, "available": true, "used": null}'::jsonb, 'D-21: this month''s voucher is there');
-- SYNC-LATER: for the locked 10th, what's overdue no longer refuses it first; a tick made now, after the lock, is refused.
select throws_ok($$ select pg_temp.tick('d2100000-0000-4000-8000-0000000000c1', '2027-03-10') $$,
  'P0001', 'day_locked', 'D-21: before the voucher, a tick made now for her 10th is refused');
select throws_ok($$ select public.use_slept_off('d2100000-0000-4000-8000-0000000000a1', '2027-03-09') $$,
  'P0001', 'not_missed', 'D-21: a day with no result can''t use it');
select is(public.use_slept_off('d2100000-0000-4000-8000-0000000000a1', '2027-03-10') ->> 'open_until',
  '2027-03-11T22:00:00+00:00', 'D-21: the voucher reopens the 10th until her next cutoff, 11pm on the 11th');
select is(public.slept_off_state('d2100000-0000-4000-8000-0000000000a1') #>> '{used,day}', '2027-03-10',
  'D-21: the state shows the day it reopened');
select is((public.slept_off_state('d2100000-0000-4000-8000-0000000000a1') ->> 'available')::boolean, false,
  'D-21: and that March''s voucher is spent');
reset role;
select results_eq(
  $$ select kind::text, status::text from public.miss_items
      where member_id = 'd2100000-0000-4000-8000-0000000000e1' and day = '2027-03-10' order by kind $$,
  $$ values ('buddy_note', 'open'), ('donation', 'open'), ('reflection_note', 'open') $$,
  'D-21b: using the voucher voids none of the day''s items on its own');
select is((select count(*)::int from public.notifications
            where user_id = 'd2100000-0000-4000-8000-0000000000e2' and dedupe_key like 'slept_off:%'
              and title = 'Aisha used their I slept off' and body = 'Aisha used their I slept off for Wednesday 10 March.'),
  1, 'D-21: her buddy is told');
select is((select count(*)::int from public.audit_log
            where space_id = 'd2100000-0000-4000-8000-0000000000a1' and action = 'slept_off.used'
              and actor_id = 'd2100000-0000-4000-8000-0000000000e1' and details ->> 'day' = '2027-03-10'),
  1, 'D-21: the use is in the audit log');

-- She ticks the reopened day; it is worked out again as a normal day ----------------------------
select pg_temp.act_as('d2100000-0000-4000-8000-0000000000e1');
select is(public.slept_off_day('d2100000-0000-4000-8000-0000000000a1', '2027-03-10') -> 'tasks',
  '[{"id": "d2100000-0000-4000-8000-0000000000c1", "done": false, "must": true, "title": "Fajr", "builtin": null},
    {"id": "d2100000-0000-4000-8000-0000000000c2", "done": false, "must": false, "title": "Quran", "builtin": null}]'::jsonb,
  'D-21: the reopened day lists its actions, MUST first');
select is(pg_temp.tick('d2100000-0000-4000-8000-0000000000c1', '2027-03-10') ->> 'done', '1',
  'D-21: a tick on the reopened day counts');
select is(pg_temp.status('d2100000-0000-4000-8000-0000000000e1', '2027-03-10'), 'missed',
  'D-21: 1 of 2 is under 80%, so the day is still missed');
reset role;
select is((select count(*)::int from public.miss_items
            where member_id = 'd2100000-0000-4000-8000-0000000000e1' and day = '2027-03-10' and status = 'open'),
  3, 'D-21b: closing as missed again adds nothing new, and the three items stay owed');
select pg_temp.act_as('d2100000-0000-4000-8000-0000000000e1');
select pg_temp.tick('d2100000-0000-4000-8000-0000000000c2', '2027-03-10');
reset role;
select is(pg_temp.status('d2100000-0000-4000-8000-0000000000e1', '2027-03-10'), 'perfect',
  'D-21: both ticked: the day is perfect');
select is(pg_temp.coins('d2100000-0000-4000-8000-0000000000e1', 'day:2027-03-10'), 3, 'D-21: +3 coins for the perfect day, once');
select is(pg_temp.xp('d2100000-0000-4000-8000-0000000000e1', 'day:2027-03-10'), 20, 'D-21: +20 XP for the perfect day');
select is(pg_temp.coins('d2100000-0000-4000-8000-0000000000e2', 'buddy:d2100000-0000-4000-8000-0000000000e1:2027-03-10'), 1,
  'D-21: her buddy gets the perfect-day coin');
select is((select streak from public.member_stats where user_id = 'd2100000-0000-4000-8000-0000000000e1'), 1,
  'D-21: the streak counts the day');
select is((select count(*)::int from public.miss_items
            where member_id = 'd2100000-0000-4000-8000-0000000000e1' and day = '2027-03-10' and status <> 'void'),
  0, 'D-21: the items stay void once the day counts');

-- After her cutoff the day is closed again ------------------------------------------------------
select pg_temp.at('2027-03-11 22:05+00');
select pg_temp.act_as('d2100000-0000-4000-8000-0000000000e1');
select throws_ok($$ select pg_temp.tick('d2100000-0000-4000-8000-0000000000c2', '2027-03-10', false) $$,
  'P0001', 'day_locked', 'D-21: after the cutoff the reopened day is locked again');
reset role;
select is(private.close_member_day('d2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e1', '2027-03-11')::text,
  'missed', 'D-21: she misses the 11th');

-- One a month, counted in the month of use -----------------------------------------------------
select pg_temp.at('2027-03-12 09:00+00');
select pg_temp.act_as('d2100000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.use_slept_off('d2100000-0000-4000-8000-0000000000a1', '2027-03-11') $$,
  'P0001', 'slept_off_used', 'D-21: a second use in March is refused');
select throws_ok($$ select public.use_slept_off('d2100000-0000-4000-8000-0000000000a1', '2027-03-10') $$,
  'P0001', 'not_missed', 'D-21: a day that counts can''t use it');
reset role;
insert into public.extension_requests (space_id, user_id, kind, miss_item_id, reason, deadline)
select space_id, owner_id, 'donation', id, 'Paying on Friday', due_at from public.miss_items
 where member_id = 'd2100000-0000-4000-8000-0000000000e1' and day = '2027-03-11' and kind = 'donation';

-- 1 April: a new month, a new voucher; no deadline on the day it reopens
select pg_temp.at('2027-04-01 09:00+00');
select pg_temp.act_as('d2100000-0000-4000-8000-0000000000e1');
select is((public.slept_off_state('d2100000-0000-4000-8000-0000000000a1') ->> 'available')::boolean, true,
  'D-21: April has its own voucher; March''s doesn''t carry over or block it');
select is(public.use_slept_off('d2100000-0000-4000-8000-0000000000a1', '2027-03-11') ->> 'day', '2027-03-11',
  'D-21: an older missed day can use it (no deadline)');
reset role;
select is((select status from public.extension_requests where user_id = 'd2100000-0000-4000-8000-0000000000e1'), 'pending',
  'D-21b: a pending extension stays, as its item is still owed');
select is((select count(*)::int from private.overdue_items('d2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e1', '2027-04-01 09:00+00')),
  0, 'D-21: nothing of hers is overdue any more');
select is((select month from public.slept_off_uses where day = '2027-03-11'), '2027-04-01'::date,
  'D-21: the use is counted in April, the month it was used');

-- Days that can't use it -------------------------------------------------------------------------
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked) values
  ('d2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e2', '2027-04-02', 'leave', 0, 0, 0, false, false),
  ('d2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e2', '2027-04-03', 'paused', 0, 0, 0, false, false),
  ('d2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e2', '2027-04-04', 'free', 0, 0, 0, false, false),
  ('d2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e2', '2027-04-05', 'pardoned', 2, 0, 0, true, false),
  ('d2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e2', '2027-04-06', 'missed', 2, 0, 0, false, true),
  ('d2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e2', '2027-04-07', 'missed', 2, 0, 0, false, false);
insert into public.pardon_requests (space_id, member_id, day, requested_by) values
  ('d2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e2', '2027-04-07', 'd2100000-0000-4000-8000-0000000000e1');
select pg_temp.at('2027-04-08 09:00+00');
select pg_temp.act_as('d2100000-0000-4000-8000-0000000000e2');
select throws_ok($$ select public.use_slept_off('d2100000-0000-4000-8000-0000000000a1', '2027-04-02') $$, 'P0001', 'not_missed', 'D-21: not a leave day');
select throws_ok($$ select public.use_slept_off('d2100000-0000-4000-8000-0000000000a1', '2027-04-03') $$, 'P0001', 'not_missed', 'D-21: not a paused day');
select throws_ok($$ select public.use_slept_off('d2100000-0000-4000-8000-0000000000a1', '2027-04-04') $$, 'P0001', 'not_missed', 'D-21: not a free day');
select throws_ok($$ select public.use_slept_off('d2100000-0000-4000-8000-0000000000a1', '2027-04-05') $$, 'P0001', 'not_missed', 'D-21: not a pardoned day');
select throws_ok($$ select public.use_slept_off('d2100000-0000-4000-8000-0000000000a1', '2027-04-06') $$, 'P0001', 'day_blocked', 'D-21: not a day missed because ticking was blocked');
select throws_ok($$ select public.use_slept_off('d2100000-0000-4000-8000-0000000000a1', '2027-04-07') $$, 'P0001', 'pardon_open', 'D-21: not while a pardon for it is being decided');

-- Who sees what ------------------------------------------------------------------------------
select is((select count(*)::int from public.slept_off_uses), 0, 'D-21: her buddy can''t see her uses');
select throws_ok($$ insert into public.slept_off_uses (space_id, user_id, day, month, open_until)
                    values ('d2100000-0000-4000-8000-0000000000a1', 'd2100000-0000-4000-8000-0000000000e2', '2027-04-07', '2027-04-01', now() + interval '1 day') $$,
  '42501', null, 'D-21: a member can''t write a use directly');
reset role;
select pg_temp.act_as('d2100000-0000-4000-8000-0000000000e1');
select is((select count(*)::int from public.slept_off_uses), 2, 'D-21: she sees her own two uses');
reset role;
select pg_temp.act_as('d2100000-0000-4000-8000-0000000000e3');
select is((select count(*)::int from public.slept_off_uses where space_id = 'd2100000-0000-4000-8000-0000000000a1'), 2,
  'D-21: an admin sees every use in the Space');
reset role;
select pg_temp.act_as('d2100000-0000-4000-8000-0000000000e4');
select throws_ok($$ select public.use_slept_off('d2100000-0000-4000-8000-0000000000a2', '2027-04-07') $$,
  'P0001', 'slept_off_off', 'D-21: refused where the Space has it off');
select throws_ok($$ select public.use_slept_off('d2100000-0000-4000-8000-0000000000a1', '2027-04-07') $$,
  '42501', 'not_allowed', 'D-21: refused in a Space she isn''t in');
reset role;
select ok(not has_function_privilege('anon', 'public.use_slept_off(uuid, date)', 'execute'),
  'D-21: signed-out callers can''t use it');

select * from finish();
rollback;
