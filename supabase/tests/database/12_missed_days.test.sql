-- D-05: a missed day and what happens next. Done when: a missed day creates exactly the items the
-- Space settings ask for, with the right deadlines; overdue items block ticking; bail-outs deduct
-- coins once. Also DEC-21 (a blocked day is a missed day), review, and voiding on a late tick.
-- Space M: WMT rules (all three items, NGN 5,000). u1 and u2 (Lagos) are buddies; u3 is an admin.
-- Space R asks only for the reflection; u4 is in it. Only this test's own rows are checked.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(39);

insert into auth.users (id, email) values
  ('d5000000-0000-4000-8000-0000000000e1', 'd5-u1@example.test'),
  ('d5000000-0000-4000-8000-0000000000e2', 'd5-u2@example.test'),
  ('d5000000-0000-4000-8000-0000000000e3', 'd5-admin@example.test'),
  ('d5000000-0000-4000-8000-0000000000e4', 'd5-u4@example.test');
update public.profiles set gender = 'sister'
 where id in ('d5000000-0000-4000-8000-0000000000e1', 'd5000000-0000-4000-8000-0000000000e2');

insert into public.spaces (id, slug, name) values
  ('d5000000-0000-4000-8000-0000000000a1', 'd5-wmt', 'Missed'),
  ('d5000000-0000-4000-8000-0000000000a2', 'd5-gentle', 'Reflection only');
insert into public.space_settings (space_id, miss_pledge_kobo) values ('d5000000-0000-4000-8000-0000000000a1', 500000);
insert into public.space_settings (space_id, miss_buddy_note, miss_pledge_kobo) values ('d5000000-0000-4000-8000-0000000000a2', false, null);
insert into public.memberships (space_id, user_id, role, created_at) values
  ('d5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e1', 'member', '2027-03-10 06:00+00'),
  ('d5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e2', 'member', '2027-03-10 06:00+00'),
  ('d5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e3', 'admin', '2027-03-10 06:00+00'),
  ('d5000000-0000-4000-8000-0000000000a2', 'd5000000-0000-4000-8000-0000000000e4', 'member', '2027-03-10 06:00+00');
insert into public.buddy_families (id, space_id, name) values
  ('d5000000-0000-4000-8000-0000000000f1', 'd5000000-0000-4000-8000-0000000000a1', 'Missed family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('d5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000f1',
   'd5000000-0000-4000-8000-0000000000e1', 'd5000000-0000-4000-8000-0000000000e2', 'buddy', '2027-03-01');

insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('d5000000-0000-4000-8000-0000000000b1', 'd5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e1', '2027-03-01', 'faith', 'Salah', 150, 'prayers'),
  ('d5000000-0000-4000-8000-0000000000b4', 'd5000000-0000-4000-8000-0000000000a2', 'd5000000-0000-4000-8000-0000000000e4', '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('d5000000-0000-4000-8000-0000000000c1', 'd5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e1', 'd5000000-0000-4000-8000-0000000000b1', 'Fajr', '2027-03-10'),
  ('d5000000-0000-4000-8000-0000000000c2', 'd5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e1', 'd5000000-0000-4000-8000-0000000000b1', 'Quran', '2027-03-10'),
  ('d5000000-0000-4000-8000-0000000000c4', 'd5000000-0000-4000-8000-0000000000a2', 'd5000000-0000-4000-8000-0000000000e4', 'd5000000-0000-4000-8000-0000000000b4', 'Walk', '2027-03-10');

-- Uploaded files (F-07): a long enough reflection, a short one, a proof, a buddy note.
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds) values
  ('d5000000-0000-4000-8000-0000000000f1', 'd5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e1', 'reflection_note', 'audio/webm', 1000, 300),
  ('d5000000-0000-4000-8000-0000000000f2', 'd5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e1', 'reflection_note', 'audio/webm', 1000, 100),
  ('d5000000-0000-4000-8000-0000000000f3', 'd5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e1', 'donation_proof', 'image/jpeg', 1000, null),
  ('d5000000-0000-4000-8000-0000000000f4', 'd5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e1', 'buddy_note', 'audio/webm', 1000, 130);

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.item(p_member text, p_day text, p_kind text) returns public.miss_items language sql as $$
  select * from public.miss_items where member_id = p_member::uuid and day = p_day::date and kind = p_kind::public.miss_item_kind
$$;
create function pg_temp.tick(p_task text, p_day text, p_at text default null) returns jsonb language sql as $$
  select public.set_task_done(p_task::uuid, p_day::date, true, gen_random_uuid(), p_at::timestamptz)
$$;

-- 10 March: u1 ticks nothing. The day closes as missed --------------------------------------
select pg_temp.at('2027-03-10 22:05+00');
select is(private.close_member_day('d5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e1', '2027-03-10')::text,
  'missed', 'u1''s 10th is missed');
select results_eq(
  $$ select kind::text, owner_id::text from public.miss_items
      where member_id = 'd5000000-0000-4000-8000-0000000000e1' and day = '2027-03-10' order by kind $$,
  $$ values ('buddy_note', 'd5000000-0000-4000-8000-0000000000e2'), ('donation', 'd5000000-0000-4000-8000-0000000000e1'),
            ('reflection_note', 'd5000000-0000-4000-8000-0000000000e1') $$,
  'WMT settings: her reflection, her buddy''s note (owed by the buddy) and her donation');
select is((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).due_at, '2027-03-11 08:00+00'::timestamptz,
  'the voice notes are due at 9am the next morning, her time');
select is((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'buddy_note')).due_at, '2027-03-11 08:00+00'::timestamptz,
  'the buddy''s note too (on the member''s clock)');
select is((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'donation')).due_at, '2027-03-13 22:00+00'::timestamptz,
  'the donation proof is due 72 hours after the cutoff');
select results_eq(
  $$ select min_seconds::int, amount_kobo from public.miss_items
      where member_id = 'd5000000-0000-4000-8000-0000000000e1' and day = '2027-03-10' order by kind $$,
  $$ values (300, null::bigint), (120, null::bigint), (null::int, 500000::bigint) $$,
  '5 minutes, 2 minutes and NGN 5,000, from the Space settings');
select is(private.close_member_day('d5000000-0000-4000-8000-0000000000a2', 'd5000000-0000-4000-8000-0000000000e4', '2027-03-10')::text,
  'missed', 'u4''s 10th is missed too');
select results_eq(
  $$ select kind::text from public.miss_items where member_id = 'd5000000-0000-4000-8000-0000000000e4' $$,
  $$ values ('reflection_note') $$, 'a Space that asks only for the reflection gets only that');
select private.close_member_day('d5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e1', '2027-03-10');
select is((select count(*)::int from public.miss_items where member_id = 'd5000000-0000-4000-8000-0000000000e1'), 3,
  'closing again opens nothing new');

-- 11 March: the 9am deadline ------------------------------------------------------------------
select pg_temp.at('2027-03-11 07:00+00');
select pg_temp.act_as('d5000000-0000-4000-8000-0000000000e1');
select lives_ok($$ select pg_temp.tick('d5000000-0000-4000-8000-0000000000c1', '2027-03-11') $$, 'before 9am she can tick');
select pg_temp.at('2027-03-11 08:01+00');
select throws_ok($$ select pg_temp.tick('d5000000-0000-4000-8000-0000000000c2', '2027-03-11') $$, 'P0001', 'ticking_blocked',
  'after 9am, with her voice note overdue, ticking is blocked');
select throws_ok($$ select public.submit_miss_item((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id,
                                                   'd5000000-0000-4000-8000-0000000000f2') $$,
  'P0001', 'too_short', 'a voice note under 5 minutes isn''t taken');
select throws_ok($$ select public.submit_miss_item((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id,
                                                   'd5000000-0000-4000-8000-0000000000f3') $$,
  'P0001', 'wrong_file', 'nor a donation proof for a voice note');
select lives_ok($$ select public.submit_miss_item((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id,
                                                  'd5000000-0000-4000-8000-0000000000f1') $$,
  'she hands in her 5-minute voice note (late)');
select lives_ok($$ select pg_temp.tick('d5000000-0000-4000-8000-0000000000c2', '2027-03-11') $$, 'and can tick again');

-- Bail-outs -------------------------------------------------------------------------------------
reset role;
insert into public.coin_ledger (space_id, user_id, amount, reason, key) values
  ('d5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e1', 60, 'test', 'd5-test-coins');
select pg_temp.act_as('d5000000-0000-4000-8000-0000000000e1');
select is(public.bail_out_miss_item((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'donation')).id), 50,
  'she bails out of the donation for 50 coins');
select throws_ok($$ select public.bail_out_miss_item((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'donation')).id) $$,
  'P0001', 'not_open', 'only once');
select is((select coins from public.member_stats where user_id = 'd5000000-0000-4000-8000-0000000000e1'
            and space_id = 'd5000000-0000-4000-8000-0000000000a1'), 10, 'her balance drops by 50, once');
select throws_ok($$ select public.bail_out_miss_item((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id) $$,
  'P0001', 'not_enough_coins', 'a voice note bail-out (100) needs the coins');
select pg_temp.act_as('d5000000-0000-4000-8000-0000000000e2');
select throws_ok($$ select public.bail_out_miss_item((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'buddy_note')).id) $$,
  'P0001', 'no_bail_out', 'a buddy note can never be bailed out');

-- Review ------------------------------------------------------------------------------------------
select pg_temp.act_as('d5000000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.review_miss_item((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id, true) $$,
  '42501', 'not_allowed', 'members can''t confirm their own items');
select pg_temp.act_as('d5000000-0000-4000-8000-0000000000e3');
select public.review_miss_item((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id, false, 'Please record it again: we could not hear it.');
select results_eq(
  $$ select status::text, note from pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note') $$,
  $$ values ('open', 'Please record it again: we could not hear it.') $$, 'an admin can ask again, with a note');
select pg_temp.act_as('d5000000-0000-4000-8000-0000000000e1');
select throws_ok($$ select pg_temp.tick('d5000000-0000-4000-8000-0000000000c2', '2027-03-11') $$, 'P0001', 'ticking_blocked',
  'asked again past the deadline, it blocks ticking again');
select public.submit_miss_item((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id, 'd5000000-0000-4000-8000-0000000000f1');
select pg_temp.act_as('d5000000-0000-4000-8000-0000000000e3');
select public.review_miss_item((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id, true);
select is((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).status::text, 'confirmed',
  'then confirms it');
reset role;
select is((select count(*)::int from public.audit_log where target_id = (pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id),
  2, 'both reviews are in the audit log');

-- DEC-21: u2 never sent her buddy note, so her 11th was blocked at the lock --------------------
select pg_temp.at('2027-03-11 22:05+00');
select is(private.close_member_day('d5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e2', '2027-03-11')::text,
  'missed', 'a day blocked at the lock is a missed day, even with no actions (DEC-21)');
select is((select blocked from public.day_results where user_id = 'd5000000-0000-4000-8000-0000000000e2' and day = '2027-03-11'), true,
  'marked as blocked');
select is((select count(*)::int from public.miss_items where member_id = 'd5000000-0000-4000-8000-0000000000e2' and day = '2027-03-11'), 3,
  'with its own items');
select is(private.close_member_day('d5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e1', '2027-03-11')::text,
  'perfect', 'u1 dealt with everything before the lock: her 11th counts');
select pg_temp.act_as('d5000000-0000-4000-8000-0000000000e1');
select lives_ok($$ select public.submit_miss_item((pg_temp.item('d5000000-0000-4000-8000-0000000000e2', '2027-03-11', 'buddy_note')).id,
                                                  'd5000000-0000-4000-8000-0000000000f4') $$,
  'u1 sends the 2-minute note for her buddy''s missed day');
reset role;
insert into public.coin_ledger (space_id, user_id, amount, reason, key) values
  ('d5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e1', 100, 'test', 'd5-test-coins-2');

-- A late tick turns a missed day into a counted one: its items are voided, bail-outs refunded ----
select pg_temp.at('2027-03-12 12:00+00');
select pg_temp.act_as('d5000000-0000-4000-8000-0000000000e1');
select pg_temp.tick('d5000000-0000-4000-8000-0000000000c1', '2027-03-12');
reset role;
select pg_temp.at('2027-03-12 22:05+00');
select private.close_member_day('d5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e1', '2027-03-12');
select pg_temp.act_as('d5000000-0000-4000-8000-0000000000e1');
select public.bail_out_miss_item((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-12', 'donation')).id);
select pg_temp.at('2027-03-12 23:30+00');   -- AUD-01: within 2 hours of the lock, before anything is overdue
select is(pg_temp.tick('d5000000-0000-4000-8000-0000000000c2', '2027-03-12', '2027-03-12 21:00+00') ->> 'pct', '100',
  'an offline tick from before the cutoff syncs within 2 hours (DEC-22, AUD-01)');
reset role;
select is((select count(*)::int from public.miss_items where member_id = 'd5000000-0000-4000-8000-0000000000e1'
            and day = '2027-03-12' and status <> 'void'), 0, 'the day counts now, so its items are voided');
select is((select sum(amount)::int from public.coin_ledger where user_id = 'd5000000-0000-4000-8000-0000000000e1'
            and key like 'bail:' || (pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-12', 'donation')).id || '%'), 0,
  'and the bail-out coins come back');

-- ...and an offline untick from before the cutoff. SYNC-LATER: one that reaches us after the lock can't make a counted day
-- missed, so it's refused. The engine's own re-close is still tested: the untick is written as a correction, then the day is
-- judged again. The items open again clean (no stale bail-out or submission hiding them), and a second bail-out is charged once.
select pg_temp.act_as('d5000000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.set_task_done('d5000000-0000-4000-8000-0000000000c2'::uuid, '2027-03-12'::date, false, gen_random_uuid(),
                            '2027-03-12 21:30+00'::timestamptz) $$, 'P0001', 'day_locked', 'SYNC-LATER: a late untick that would make it missed is refused');
reset role;
alter table public.task_days disable trigger task_days_lock;
update public.task_days set done = false, ticked_at = '2027-03-12 21:30+00'
 where task_id = 'd5000000-0000-4000-8000-0000000000c2' and day = '2027-03-12';
alter table public.task_days enable trigger task_days_lock;
select private.close_member_day('d5000000-0000-4000-8000-0000000000a1', 'd5000000-0000-4000-8000-0000000000e1', '2027-03-12');
select is((select (status::text, bailed_at is null, submitted_at is null)::text from public.miss_items
            where member_id = 'd5000000-0000-4000-8000-0000000000e1' and day = '2027-03-12' and kind = 'donation'),
  '(open,t,t)', 'missed again: the donation opens again with no stale bail-out');
select pg_temp.act_as('d5000000-0000-4000-8000-0000000000e1');
select is(public.bail_out_miss_item((pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-12', 'donation')).id), 50,
  'she can bail out of it again');
reset role;
select is((select sum(amount)::int from public.coin_ledger where user_id = 'd5000000-0000-4000-8000-0000000000e1'
            and key like 'bail:' || (pg_temp.item('d5000000-0000-4000-8000-0000000000e1', '2027-03-12', 'donation')).id || '%'), -50,
  'charged once more, not twice');

-- Who sees what ---------------------------------------------------------------------------------
select pg_temp.act_as('d5000000-0000-4000-8000-0000000000e2');
select results_eq(
  $$ select kind::text from public.miss_items where member_id = 'd5000000-0000-4000-8000-0000000000e1' and day = '2027-03-10' $$,
  $$ values ('buddy_note') $$, 'the buddy sees the note she owes, not the member''s own items');
select pg_temp.act_as('d5000000-0000-4000-8000-0000000000e4');
select is_empty($$ select 1 from public.miss_items where space_id = 'd5000000-0000-4000-8000-0000000000a1' $$,
  'someone in another Space sees nothing');

select * from finish();
rollback;
