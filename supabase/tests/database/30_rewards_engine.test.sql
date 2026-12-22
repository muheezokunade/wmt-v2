-- G-03: the rewards engine (C10, DEC-13). Done when: balances rebuild exactly from the ledgers;
-- caps hold under rapid tapping; no award fires twice. Also: rules per Space, no XP while
-- something is overdue, Close your day, the whole family on track, streak milestones.
-- u1 and u2 share a family in Space R; u3 owes an overdue voice note. Own rows only (F-09).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(17);

select set_config('wmt.test_now', '2027-03-10 19:00+00', true);   -- 8pm in Lagos
insert into auth.users (id, email) values
  ('a3000000-0000-4000-8000-0000000000e1', 'g3-u1@example.test'),
  ('a3000000-0000-4000-8000-0000000000e2', 'g3-u2@example.test'),
  ('a3000000-0000-4000-8000-0000000000e3', 'g3-u3@example.test');
insert into public.spaces (id, slug, name) values ('a3000000-0000-4000-8000-0000000000a1', 'g3-rewards', 'Rewards');
insert into public.space_settings (space_id) values ('a3000000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id)
select 'a3000000-0000-4000-8000-0000000000a1', u
  from unnest(array['a3000000-0000-4000-8000-0000000000e1', 'a3000000-0000-4000-8000-0000000000e2', 'a3000000-0000-4000-8000-0000000000e3']::uuid[]) u;
insert into public.buddy_families (id, space_id, name) values ('a3000000-0000-4000-8000-0000000000f1', 'a3000000-0000-4000-8000-0000000000a1', 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select 'a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000f1', u, '2027-03-01'
  from unnest(array['a3000000-0000-4000-8000-0000000000e1', 'a3000000-0000-4000-8000-0000000000e2']::uuid[]) u;

create function pg_temp.xp(p_user text, p_reason text default null) returns int language sql as $$
  select coalesce(sum(amount), 0)::int from public.xp_ledger
   where space_id = 'a3000000-0000-4000-8000-0000000000a1' and user_id = p_user::uuid and (p_reason is null or reason = p_reason)
$$;

select is((select count(*)::int from public.reward_rules where space_id = 'a3000000-0000-4000-8000-0000000000a1'), 16,
  'a new Space starts with the C10 rules');

-- Close your day: 5 XP, once.
insert into public.journal_entries (space_id, user_id, day, gratitude, client_id) values
  ('a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e1', '2027-03-10', 'Fajr', gen_random_uuid());
select is(pg_temp.xp('a3000000-0000-4000-8000-0000000000e1', 'close_day'), 5, 'closing the day earns 5 XP');
select is(private.award_xp('a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e1', 'close_day', 'close:2027-03-10'), 0,
  'and the same award never fires twice');

-- M-12: an entry with nothing in it earns nothing, until something is added; then once.
insert into public.journal_entries (space_id, user_id, day, gratitude, reflection, client_id) values
  ('a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e2', '2027-03-10', '  ', null, gen_random_uuid());
select is(pg_temp.xp('a3000000-0000-4000-8000-0000000000e2', 'close_day'), 0, 'M-12: closing the day with nothing filled in earns nothing');
update public.journal_entries set share_with = '{family}'
 where user_id = 'a3000000-0000-4000-8000-0000000000e2' and day = '2027-03-10';
select is(pg_temp.xp('a3000000-0000-4000-8000-0000000000e2', 'close_day'), 0, 'M-12: nor does choosing who to share it with');
update public.journal_entries set mood = 4 where user_id = 'a3000000-0000-4000-8000-0000000000e2' and day = '2027-03-10';
select is(pg_temp.xp('a3000000-0000-4000-8000-0000000000e2', 'close_day'), 5, 'M-12: one answer earns the 5 XP');
update public.journal_entries set mood = null where user_id = 'a3000000-0000-4000-8000-0000000000e2' and day = '2027-03-10';
update public.journal_entries set mood = 5 where user_id = 'a3000000-0000-4000-8000-0000000000e2' and day = '2027-03-10';
select is(pg_temp.xp('a3000000-0000-4000-8000-0000000000e2', 'close_day'), 5, 'M-12: emptying it and filling it in again earns nothing more');

-- Rapid tapping: ten buddy check-ins at once. "Other" XP stops at 30 for the day (5 already from closing).
create temp table taps as
select private.award_xp('a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e1', 'buddy_checkin', 'checkin:' || n) as got
  from generate_series(1, 10) n;
select is((select sum(got)::int from taps), 25, 'ten check-ins give only the 25 left under the cap');
select is(pg_temp.xp('a3000000-0000-4000-8000-0000000000e1', 'close_day') + pg_temp.xp('a3000000-0000-4000-8000-0000000000e1', 'buddy_checkin'), 30,
  'capped XP for the day is exactly 30');
select is(private.award_xp('a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e1', 'goal_hit', 'goal:g1'), 100,
  'goals aren''t capped');

-- Overdue: nothing until it's cleared.
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds) values
  ('a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e3', 'a3000000-0000-4000-8000-0000000000e3',
   '2027-03-08', 'reflection_note', '2027-03-09 08:00+00', 300);
select is(private.award_xp('a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e3', 'goal_hit', 'goal:g3'), 0,
  'no XP while a voice note is overdue');
update public.miss_items set submitted_at = '2027-03-10 18:00+00' where owner_id = 'a3000000-0000-4000-8000-0000000000e3';
select is(private.award_xp('a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e3', 'goal_hit', 'goal:g3'), 100,
  'and XP again once it''s done');

-- The whole family on track the same day: 15 each, when the last one closes.
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values
  ('a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e1', '2027-03-09', 'met', 5, 4, 80);
select is(pg_temp.xp('a3000000-0000-4000-8000-0000000000e2', 'family_on_track'), 0, 'not while someone hasn''t closed on track');
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values
  ('a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e2', '2027-03-09', 'perfect', 5, 5, 100);
select results_eq(
  $$ select pg_temp.xp('a3000000-0000-4000-8000-0000000000e1', 'family_on_track'), pg_temp.xp('a3000000-0000-4000-8000-0000000000e2', 'family_on_track') $$,
  $$ values (15, 15) $$, 'then 15 XP each');

-- A 7-day streak: 50 XP, once.
update public.member_stats set streak = 7, last_closed_day = '2027-03-09'
 where space_id = 'a3000000-0000-4000-8000-0000000000a1' and user_id = 'a3000000-0000-4000-8000-0000000000e2';
update public.member_stats set streak = 7 where space_id = 'a3000000-0000-4000-8000-0000000000a1' and user_id = 'a3000000-0000-4000-8000-0000000000e2';
select is(pg_temp.xp('a3000000-0000-4000-8000-0000000000e2', 'streak_7'), 50, 'a 7-day streak earns 50 XP, once');

-- Admins change a rule; the next award uses it.
update public.reward_rules set xp = 7 where space_id = 'a3000000-0000-4000-8000-0000000000a1' and rule = 'close_day';
select is(private.award_xp('a3000000-0000-4000-8000-0000000000a1', 'a3000000-0000-4000-8000-0000000000e2', 'close_day', 'close:2027-03-11'), 7,
  'rules come from the Space''s reward_rules');

select is((select count(*)::int from private.stats_drift() where space_id = 'a3000000-0000-4000-8000-0000000000a1'), 0,
  'balances equal their ledgers exactly');

select * from finish();
rollback;
