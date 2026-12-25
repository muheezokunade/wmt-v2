-- NEWCOMERS (20270222890000; Reviewer, #830 25 Dec 10:12): a sign-up's first counted day is never before the open season's
-- first day. Until then their actions show and take ticks, the free days start at the first tick, and nothing counts: no
-- missed day, no item, no pause, no "Still time"/"One hour", not "quiet". Moved, returning and already-counting members are
-- untouched, and no closed day changes. Made-up people in a group of their own, whose open season 2027 starts on 1 January.
--   u1 signs up Sat 26 Dec and accepts; u2 signs up and puts the welcome off; u3 moved from the old app; u4 came back, having
--   accepted the rules in an earlier stay; u5 joined in November and is already counting (before the update); u6 joined on
--   Saturday before the update (the back-fill); u7 joins by invite.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(27);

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
insert into auth.users (id, email) select pg_temp.u(n), 'fd-u' || n || '@example.test' from generate_series(0, 7) n;
update public.profiles set gender = 'sister', first_name = 'Test', time_zone = 'Africa/Lagos' where id in (select pg_temp.u(n) from generate_series(0, 7) n);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'fd-one', 'First day, disposable');
insert into public.space_settings (space_id, salah_built_in, miss_pledge_kobo, use_member_time_zone, open_seasons)
values (pg_temp.s(), true, 500000, true, '{}');
insert into public.member_plans (space_id, name, amount_kobo, trial_days, active) values (pg_temp.s(), 'Monthly', 500000, 10, true);
insert into public.memberships (space_id, user_id, role) values (pg_temp.s(), pg_temp.u(0), 'owner');
insert into private.season_first_days (space_id, season, first_day) values (pg_temp.s(), '2027', '2027-01-01');
-- Before the season opens: u5 signs up in November, accepts, and counts from the next day. u4 accepted then and left.
select pg_temp.join(5);
select pg_temp.accept(5);
insert into public.memberships (space_id, user_id, status) values (pg_temp.s(), pg_temp.u(4), 'left');
insert into public.covenant_acceptances (space_id, user_id, version, accepted_at) values (pg_temp.s(), pg_temp.u(4), 'old', '2026-11-10');
select is((select counts_from from private.rules_first where user_id = pg_temp.u(5)), null, 'FD-1: no season open, no first day: u5 counts from the day after the rules');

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
select is((select to_jsonb(r) from public.day_results r where user_id = pg_temp.u(5) and day = '2026-12-25'), (select v from got where what = 'u5 closed'),
  'FD-5: and the day u5 already closed is the same');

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
select is((select trial_ends_at from public.subscriptions where user_id = pg_temp.u(1)), private.lock_at(pg_temp.s(), pg_temp.u(1), '2027-01-05'),
  'FD-13: the first tick starts the free days, as Join says (27 December to 5 January)');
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

-- 1 January counts.
select pg_temp.at('2027-01-02 07:00+00');
select is(pg_temp.close(1, '2027-01-01'), 'missed', 'FD-23: from 1 January, it counts');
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
select is((select array[(v ->> 'not_set_up')::int, (v ->> 'no_family')::int] from got where what = 'waiting'), array[1, 4],
  'FD-26: Admin home: 1 hasn''t finished setting up, and isn''t among those with no family');
select is((select (m ->> 'set_up')::boolean from got, jsonb_array_elements(v) m where what = 'members' and m ->> 'user_id' = pg_temp.u(2)::text), false,
  'FD-27: Members marks who hasn''t finished');
select * from finish();
rollback;
