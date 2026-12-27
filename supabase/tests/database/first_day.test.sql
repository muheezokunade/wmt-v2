-- NEWCOMERS (20270222890000; Reviewer, #830 25 Dec 10:12): a sign-up's first counted day is never before the open season's
-- first day. Until then their actions show and take ticks, a tick starts the free days from the first counted day (891000), and nothing counts: no
-- missed day, no item, no pause, no "Still time"/"One hour", not "quiet". Moved, returning and already-counting members are
-- untouched, and no closed day changes. Made-up people in a group of their own, whose open season 2027 starts on 1 January.
--   u1 signs up Sat 26 Dec and accepts; u2 signs up and puts the welcome off; u3 moved from the old app; u4 came back, having
--   accepted the rules in an earlier stay; u5 joined in November and is already counting (before the update); u6 joined on
--   Saturday before the update (the back-fill); u7 joins by invite.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(51);

create function pg_temp.u(n int) returns uuid language sql as $$ select ('89000000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select '89000000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.join(n int) returns text language sql as $$
  select private.join_membership(pg_temp.s(), pg_temp.u(n), 'member', '{}'::jsonb, null, null) $$;
create function pg_temp.accept(n int) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(n);
  perform public.accept_covenant(pg_temp.s());
  execute 'reset role';
end $$;
create function pg_temp.asks(n int, p_day text) returns int language sql as $$
  select count(*)::int from private.tasks_on(pg_temp.s(), pg_temp.u(n), p_day::date) $$;
create function pg_temp.close(n int, p_day text) returns text language sql as $$
  select private.close_member_day(pg_temp.s(), pg_temp.u(n), p_day::date)::text $$;
create function pg_temp.owes(n int) returns int language sql as $$
  select count(*)::int from public.miss_items where owner_id = pg_temp.u(n) and status <> 'void' $$;
create temp table got (what text primary key, v jsonb);
grant all on got to authenticated;

select pg_temp.at('2026-11-10 09:00+00');
insert into auth.users (id, email) select pg_temp.u(n), 'fd-u' || n || '@example.test' from generate_series(0, 9) n;
update public.profiles set gender = 'sister', first_name = 'Test', time_zone = 'Africa/Lagos' where id in (select pg_temp.u(n) from generate_series(0, 9) n);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'fd-one', 'First day, disposable');
insert into public.space_settings (space_id, salah_built_in, miss_pledge_kobo, use_member_time_zone, open_seasons)
values (pg_temp.s(), true, 500000, true, '{}');
insert into public.member_plans (space_id, name, amount_kobo, trial_days, active) values (pg_temp.s(), 'Monthly', 500000, 10, true);
insert into public.memberships (space_id, user_id, role) values (pg_temp.s(), pg_temp.u(0), 'owner');
insert into private.season_first_days (space_id, season, first_day, signups_from) values (pg_temp.s(), '2027', '2027-01-01', '2026-12-26');
-- Before the season opens: u5 signs up in November, accepts, and counts from the next day. u4 accepted then and left.
select pg_temp.join(5);
select pg_temp.accept(5);
insert into public.memberships (space_id, user_id, status) values (pg_temp.s(), pg_temp.u(4), 'left');
insert into public.covenant_acceptances (space_id, user_id, version, accepted_at) values (pg_temp.s(), pg_temp.u(4), 'old', '2026-11-10');
select is((select counts_from from private.rules_first where user_id = pg_temp.u(5)), null, 'FD-1: no season open, no first day: u5 counts from the day after the rules');

-- u8 signed up on 20 December in the new app, accepted, and has counted since: a day closed on the 25th.
select pg_temp.at('2026-12-20 09:00+00');
insert into private.rules_first (space_id, user_id, since) values (pg_temp.s(), pg_temp.u(8), '2026-12-20');
insert into public.memberships (space_id, user_id) values (pg_temp.s(), pg_temp.u(8));
select pg_temp.accept(8);
select pg_temp.at('2026-12-26 07:00+00');
select pg_temp.close(8, '2026-12-25');

-- Saturday 26 December: the season opens; u6 signs up and accepts before the update (as if the update weren't there yet).
select pg_temp.at('2026-12-26 09:00+00');
update public.space_settings set open_seasons = '{2027}' where space_id = pg_temp.s();
insert into private.rules_first (space_id, user_id, since) values (pg_temp.s(), pg_temp.u(6), '2026-12-26');
insert into public.memberships (space_id, user_id) values (pg_temp.s(), pg_temp.u(6));
select pg_temp.accept(6);
-- u5 has a closed day already; the back-fill must not touch it or u5.
select pg_temp.close(5, '2026-12-25');
insert into got values ('u5 closed', (select to_jsonb(r) from public.day_results r where user_id = pg_temp.u(5) and day = '2026-12-25'));
select is(private.newcomers_back_fill(), 1, 'FD-2: the back-fill takes the one who signed up on Saturday and hasn''t started');
select is((select counts_from from private.rules_first where user_id = pg_temp.u(6)), '2027-01-01'::date, 'FD-3: u6, signed up before the update, starts on 1 January');
select is((select counts_from from private.rules_first where user_id = pg_temp.u(5)), null, 'FD-4: u5, already counting, keeps counting');
select is((select counts_from from private.rules_first where user_id = pg_temp.u(8)), null, 'FD-4b: u8, signed up on 20 December and counting, is left exactly as before');
select is((select to_jsonb(r) from public.day_results r where user_id = pg_temp.u(5) and day = '2026-12-25'), (select v from got where what = 'u5 closed'),
  'FD-5: and the day u5 already closed is the same');

-- u9 accepts on Saturday; the update lands late. At 00:15 on Sunday, and at 22:50 on Sunday, nothing of theirs has closed
-- from Day 1 (Sunday) on, so the season's day is theirs. Once Sunday has closed (00:15 Monday), it isn't: they keep counting.
insert into private.rules_first (space_id, user_id, since) values (pg_temp.s(), pg_temp.u(9), '2026-12-26');
insert into public.memberships (space_id, user_id) values (pg_temp.s(), pg_temp.u(9));
select pg_temp.accept(9);
select pg_temp.close(9, '2026-12-26');   -- Saturday, the day they joined, closes (nothing to count)
select pg_temp.at('2026-12-26 23:15+00');
select is(private.newcomers_back_fill(), 1, 'FD-4c: at 00:15 on Sunday, the one who accepted on Saturday is covered');
update private.rules_first set counts_from = null where user_id = pg_temp.u(9);
select pg_temp.at('2026-12-27 21:50+00');
select is(private.newcomers_back_fill(), 1, 'FD-4d: at 22:50 on Sunday too');
update private.rules_first set counts_from = null where user_id = pg_temp.u(9);
select pg_temp.at('2026-12-27 23:15+00');
select pg_temp.close(9, '2026-12-27');
select is(private.newcomers_back_fill(), 0, 'FD-4e: at 00:15 on Monday, Sunday has closed: they keep counting');
select pg_temp.at('2026-12-26 09:30+00');

-- Signing up now.
select pg_temp.join(1), pg_temp.join(2), pg_temp.join(4);
insert into public.memberships (space_id, user_id) values (pg_temp.s(), pg_temp.u(3));
insert into public.onboarding (space_id, user_id, step, from_old_app) values (pg_temp.s(), pg_temp.u(3), 1, true);
select is((select counts_from from private.rules_first where user_id = pg_temp.u(1)), '2027-01-01'::date, 'FD-6: a new sign-up keeps the season''s first day');
select ok(not exists (select 1 from private.rules_first where user_id in (pg_temp.u(3), pg_temp.u(4))),
  'FD-7: a moved member and one coming back to rules they accepted have no waiting row');
select pg_temp.accept(1);
select is(private.first_counted_day(pg_temp.s(), pg_temp.u(1)), '2027-01-01'::date, 'FD-8: u1 accepted on Saturday: their first counted day is 1 January');
select is(private.first_counted_day(pg_temp.s(), pg_temp.u(2)), '2027-01-01'::date, 'FD-9: u2 hasn''t accepted: 1 January at the earliest');
select is(private.first_counted_day(pg_temp.s(), pg_temp.u(3)), null, 'FD-10: a moved member has none');
insert into public.tasks (space_id, owner_id, builtin, title, schedule, anchor, must, effective_from)
select pg_temp.s(), pg_temp.u(n), 'fajr', 'Fajr', 'daily', 'after_fajr', false, '2026-12-27' from unnest(array[1, 2, 3, 4]) n
 where not exists (select 1 from public.tasks t where t.owner_id = pg_temp.u(n) and t.builtin = 'fajr' and t.effective_to is null);

-- Practising: Sunday 27 December.
select pg_temp.at('2026-12-27 19:00+00');
select cmp_ok(pg_temp.asks(1, '2026-12-27'), '>', 0, 'FD-11: practising, the actions show');
select is(pg_temp.asks(2, '2026-12-27'), 0, 'FD-12: the rules not accepted, they don''t (RULES-FIRST, as before)');
select pg_temp.act_as(1);
select public.set_task_done((select id from public.tasks where owner_id = pg_temp.u(1) and builtin = 'fajr' and effective_to is null), '2026-12-27', true, gen_random_uuid(), now());
reset role;
select is((select trial_ends_at from public.subscriptions where user_id = pg_temp.u(1)), private.lock_at(pg_temp.s(), pg_temp.u(1), '2027-01-10'),
  'FD-13: a practice tick starts the free days on the first counted day, so all 10 are counted (1 to 10 January)');
select is((select details ->> 'first_day' from public.audit_log where action = 'subscription.trial_started' and actor_id = pg_temp.u(1)), '2027-01-01',
  'FD-13b: and the record says they start on 1 January');
select is((select free_from from public.subscriptions where user_id = pg_temp.u(1)), '2027-01-01'::date,
  'FD-13c: the membership keeps that day, so the screens can say when the 10 days start');
-- A pause before the 10 days start uses none of them; one that runs into them moves their end by its days from then on.
insert into public.pauses (id, space_id, user_id, start_day, end_day) values ('89000000-0000-4000-8000-0000000000b1', pg_temp.s(), pg_temp.u(1), '2026-12-29', '2026-12-30');
select is((select trial_ends_at from public.subscriptions where user_id = pg_temp.u(1)), private.lock_at(pg_temp.s(), pg_temp.u(1), '2027-01-10'),
  'FD-13d: a pause on 29 and 30 December leaves the 10 days as they are');
update public.pauses set cancelled_at = now() where id = '89000000-0000-4000-8000-0000000000b1';
insert into public.pauses (id, space_id, user_id, start_day, end_day) values ('89000000-0000-4000-8000-0000000000b2', pg_temp.s(), pg_temp.u(1), '2026-12-31', '2027-01-02');
select is((select trial_ends_at from public.subscriptions where user_id = pg_temp.u(1)), private.lock_at(pg_temp.s(), pg_temp.u(1), '2027-01-12'),
  'FD-13e: 31 December to 2 January moves their end by the two days from 1 January');
update public.pauses set cancelled_at = now() where id = '89000000-0000-4000-8000-0000000000b2';
select is((select trial_ends_at from public.subscriptions where user_id = pg_temp.u(1)), private.lock_at(pg_temp.s(), pg_temp.u(1), '2027-01-10'),
  'FD-13f: and cancelling it moves them back by the same two');
select pg_temp.act_as(1);
insert into got values ('u1 day', public.my_day(pg_temp.s()));
reset role;
select is((select v ->> 'first_day' from got where what = 'u1 day'), '2027-01-01', 'FD-14: Today knows the first day');
select is((select (v ->> 'rules_first')::boolean from got where what = 'u1 day'), false, 'FD-15: and that the rules are accepted');
select is(private.quiet_days(pg_temp.s(), pg_temp.u(6)), 0, 'FD-16: nobody practising is quiet');

-- The day closes: nothing ticked by u4 (back with old rules, counting), u1 ticked; nothing ticked tomorrow by u1.
select pg_temp.at('2026-12-28 21:30+00');
select private.queue_due_notifications();
select ok(not exists (select 1 from public.notifications where user_id = pg_temp.u(1) and title in ('Still time today', 'One hour to the lock')),
  'FD-17: no "Still time today" or "One hour to the lock" on a practice day');
select ok(exists (select 1 from public.notifications where user_id = pg_temp.u(4) and title = 'One hour to the lock'),
  'FD-18: someone counting still gets them');
select pg_temp.at('2026-12-29 07:00+00');
select is(pg_temp.close(1, '2026-12-28'), 'no_tasks', 'FD-19: a practice day with nothing ticked isn''t missed');
select is(pg_temp.owes(1), 0, 'FD-20: and asks for nothing');
select is(pg_temp.close(4, '2026-12-28'), 'missed', 'FD-21: someone counting misses it as before');
select is(pg_temp.close(3, '2026-12-28'), 'missed', 'FD-22: a moved member too');

-- Three practice days closed for u2... u1 ticked one, u6 none: History, the week, the family page and the buddy read no "missed".
select pg_temp.close(6, '2026-12-27'), pg_temp.close(6, '2026-12-28');
select pg_temp.at('2026-12-30 07:00+00');
select pg_temp.close(6, '2026-12-29');
select is((select array_agg(distinct status::text) from public.day_results where user_id = pg_temp.u(6) and day between '2026-12-27' and '2026-12-29'),
  array['no_tasks'], 'FD-28: History: three practice days, none missed, all not counted');
select is(pg_temp.owes(6), 0, 'FD-29: nothing asked for them');
insert into public.buddy_families (id, space_id, name) values ('89000000-0000-4000-8000-0000000000f2', pg_temp.s(), 'Practise');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
values (pg_temp.s(), '89000000-0000-4000-8000-0000000000f2', pg_temp.u(6), '2026-12-27'), (pg_temp.s(), '89000000-0000-4000-8000-0000000000f2', pg_temp.u(7), '2026-12-27');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
values (pg_temp.s(), '89000000-0000-4000-8000-0000000000f2', least(pg_temp.u(6), pg_temp.u(7)), greatest(pg_temp.u(6), pg_temp.u(7)), 'buddy', '2026-12-27');
insert into public.memberships (space_id, user_id) values (pg_temp.s(), pg_temp.u(7));
select pg_temp.act_as(6);
insert into got values ('u6 day', public.my_day(pg_temp.s()));
reset role;
select pg_temp.act_as(7);
insert into got values ('u7 family', public.family_space(pg_temp.s()));
reset role;
select is((select v -> 'week' from got where what = 'u6 day'), '{"closed": 0, "on_track": 0}'::jsonb, 'FD-30: Today''s week counts no practice day');
select is((select v -> 'yesterday' ->> 'status' from got where what = 'u6 day'), 'no_tasks', 'FD-31: yesterday wasn''t missed');
select is((select (m ->> 'quiet_days')::int from got, jsonb_array_elements(v -> 'members') m where what = 'u7 family' and m ->> 'user_id' = pg_temp.u(6)::text), 0,
  'FD-32: the family page and their buddy: not quiet');
select is((select v ->> 'week_pct' from got where what = 'u7 family'), null, 'FD-33: and the family''s week has no practice day in it');
select is((select count(*)::int from public.miss_items where owner_id = pg_temp.u(7)), 0, 'FD-34: their buddy owes no voice note');

-- The evening of 31 December: one notice that tomorrow counts, to those whose practice ends; not to u8 or u5.
select pg_temp.at('2026-12-31 18:30+00');
select private.queue_due_notifications();
select pg_temp.at('2026-12-31 19:40+00');
select private.queue_due_notifications();
select is((select array_agg(body) from public.notifications where user_id = pg_temp.u(1) and title = 'Tomorrow counts'),
  array['Your first day is tomorrow, Friday 1 January. It counts from Fajr.'], 'FD-35: the evening before, once');
select ok(not exists (select 1 from public.notifications where user_id in (pg_temp.u(5), pg_temp.u(8), pg_temp.u(2)) and title = 'Tomorrow counts'),
  'FD-36: not to those already counting, nor to one who hasn''t accepted');

-- 1 January counts. FIRST-PRAYERS (20270222898000): it's also their first day with prayers, and they have no actions of
-- their own, so with no prayer ticked it's "nothing to do" rather than missed. 2 January counts as always.
select pg_temp.at('2027-01-03 07:00+00');
select is(pg_temp.close(1, '2027-01-01') || ' ' || pg_temp.close(1, '2027-01-02'), 'no_tasks missed', 'FD-23: from 1 January, it counts');
select ok(pg_temp.owes(1) > 0, 'FD-24: and a missed day asks for its voice note and donation');

-- Put off: reminded the day after (27th), and three days later (30th), at 10am Lagos; never on the 28th.
select pg_temp.at('2026-12-27 09:10+00');
select private.queue_due_notifications();
select pg_temp.at('2026-12-28 09:10+00');
select private.queue_due_notifications();
select pg_temp.at('2026-12-30 09:10+00');
select private.queue_due_notifications();
select is((select array_agg(dedupe_key order by dedupe_key) from public.notifications where user_id = pg_temp.u(2) and title = 'Finish setting up'),
  array['setup:2026-12-27', 'setup:2026-12-30'], 'FD-25: "Finish setting up" the day after, and three days later');

-- Admin home and Members (a family exists, so "no family" is counted; u5 is in it).
insert into public.buddy_families (id, space_id, name) values ('89000000-0000-4000-8000-0000000000f1', pg_temp.s(), 'Firsts');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values (pg_temp.s(), '89000000-0000-4000-8000-0000000000f1', pg_temp.u(5), '2026-11-11');
select pg_temp.act_as(0);
insert into got values ('waiting', public.admin_waiting(pg_temp.s())), ('members', public.admin_members(pg_temp.s()));
reset role;
select is((select array[(v ->> 'not_set_up')::int, (v ->> 'no_family')::int] from got where what = 'waiting'), array[1, 5],
  'FD-26: Admin home: 1 hasn''t finished setting up, and isn''t among those with no family');
select is((select (m ->> 'set_up')::boolean from got, jsonb_array_elements(v) m where what = 'members' and m ->> 'user_id' = pg_temp.u(2)::text), false,
  'FD-27: Members marks who hasn''t finished');
select is((select m ->> 'free_from' from got, jsonb_array_elements(v) m where what = 'members' and m ->> 'user_id' = pg_temp.u(1)::text), '2027-01-01',
  'FD-27b: and shows the owner when someone''s free days start (891000)');
-- Someone who joins in January: exactly today's behaviour. Joins and accepts on Tue 5 January; Day 1 is the 6th.
select pg_temp.at('2027-01-05 09:00+00');
delete from public.memberships where user_id = pg_temp.u(4);
delete from private.rules_first where user_id = pg_temp.u(4);
delete from public.covenant_acceptances where user_id = pg_temp.u(4);
select pg_temp.join(4);
select pg_temp.accept(4);
select is(private.first_counted_day(pg_temp.s(), pg_temp.u(4)), '2027-01-06'::date, 'FD-37: joined in January: Day 1 is the day after the rules');
select is(private.counts_on(pg_temp.s(), pg_temp.u(4), '2027-01-05'), false, 'FD-38: the day they join doesn''t count (as before)');
select is(private.counts_on(pg_temp.s(), pg_temp.u(4), '2027-01-06'), true, 'FD-39: Day 1 counts (as before)');
select pg_temp.act_as(4);
insert into got values ('u4 jan', public.my_day(pg_temp.s()));
reset role;
select is((select v ->> 'first_day' from got where what = 'u4 jan'), '2027-01-06', 'FD-40: Today''s first day is tomorrow, so the usual words');
-- Their first tick on Day 1 starts the free days that day, as before, and there's no later start to show.
select pg_temp.at('2027-01-06 19:00+00');
delete from public.miss_items where owner_id = pg_temp.u(4);   -- from their earlier stay in this file; not what's checked here
select pg_temp.act_as(4);
select public.set_task_done((select id from public.tasks where owner_id = pg_temp.u(4) and builtin = 'fajr' and effective_to is null), '2027-01-06', true, gen_random_uuid(), now());
reset role;
select is((select array[trial_ends_at::text, coalesce(free_from::text, 'none')] from public.subscriptions where user_id = pg_temp.u(4)),
  array[private.lock_at(pg_temp.s(), pg_temp.u(4), '2027-01-15')::text, 'none'], 'FD-41: joined in January: free days from their first tick, as before (6 to 15 January)');
select * from finish();
rollback;
