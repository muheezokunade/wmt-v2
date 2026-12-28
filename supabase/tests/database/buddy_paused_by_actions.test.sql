-- PAUSED-BY-ACTIONS (Reviewer, #830 27 Dec 23:16): a buddy whose every action is paused, one by one, is paused for the buddy
-- note as an admin's full pause is (DEC-24): not asked, and a note asked before this fix never blocks them.
-- Made-up members (b8a-*), March 2027, Lagos. m misses days; b1's two actions are each paused 15 to 21 March by their own
-- request; b2 has two actions and only one paused; b3 has an admin's full pause; e4 has no actions at all. All five are
-- one family, with consent, for what the family sees. Rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(23);

create function pg_temp.id(x text) returns uuid language sql immutable as $$ select ('b8a00000-0000-4000-8000-0000000000' || x)::uuid $$;
select set_config('wmt.test_now', '2027-03-01 08:00+00', true);
insert into auth.users (id, email) select pg_temp.id(x), 'b8a-' || x || '@example.test' from unnest(array['e0','e1','e2','e3']) x;
update public.profiles set first_name = 'Member', time_zone = 'Africa/Lagos' where id in (select pg_temp.id(x) from unnest(array['e0','e1','e2','e3']) x);
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), 'b8a-paused', 'Sample Circle');
insert into public.space_settings (space_id, miss_pledge_kobo) values (pg_temp.id('a1'), 500000);
insert into public.memberships (space_id, user_id, role, created_at)
select pg_temp.id('a1'), pg_temp.id(x), 'member', '2027-02-01 06:00+00' from unnest(array['e0','e1','e2','e3']) x;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select pg_temp.id('b' || substr(x, 2)), pg_temp.id('a1'), pg_temp.id(x), '2027-03-01', 'health', 'Goal', 30, 'days'
  from unnest(array['e1','e2','e3']) x;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  (pg_temp.id('c1'), pg_temp.id('a1'), pg_temp.id('e1'), pg_temp.id('b1'), 'Walk', '2027-03-01'),
  (pg_temp.id('c2'), pg_temp.id('a1'), pg_temp.id('e1'), pg_temp.id('b1'), 'Read', '2027-03-01'),
  (pg_temp.id('c3'), pg_temp.id('a1'), pg_temp.id('e2'), pg_temp.id('b2'), 'Walk', '2027-03-01'),
  (pg_temp.id('c4'), pg_temp.id('a1'), pg_temp.id('e2'), pg_temp.id('b2'), 'Read', '2027-03-01'),
  (pg_temp.id('c5'), pg_temp.id('a1'), pg_temp.id('e3'), pg_temp.id('b3'), 'Walk', '2027-03-01');
-- One by one: one request per action.
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, series_ids, reason, status, effective_from)
select pg_temp.id('a1'), owner_id, '2027-03-15', '2027-03-21', false, array[series_id], 'A made-up reason for these test days.', 'approved', '2027-03-15'
  from public.tasks where id in (pg_temp.id('c1'), pg_temp.id('c2'), pg_temp.id('c3'));
insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.id('a1'), pg_temp.id('e3'), '2027-03-15', '2027-03-21');

create function pg_temp.asked(p_buddy text, p_day text) returns boolean language plpgsql as $$
begin
  perform private.sync_miss_items(pg_temp.id('a1'), pg_temp.id('e0'), p_day::date, true, pg_temp.id(p_buddy));
  return exists (select 1 from public.miss_items where member_id = pg_temp.id('e0') and owner_id = pg_temp.id(p_buddy)
                   and day = p_day::date and kind = 'buddy_note' and status = 'open');
end $$;
create function pg_temp.overdue(p_owner text, p_day text, p_at text) returns int language sql as $$
  select count(*)::int from private.overdue_items(pg_temp.id('a1'), pg_temp.id(p_owner), p_at::timestamptz) where kind = 'buddy_note' and day = p_day::date $$;

-- Asked or not ----------------------------------------------------------------------------------------------------------
select is(private.paused_whole_day(pg_temp.id('a1'), pg_temp.id('e1'), '2027-03-17'), true,
  'PBA-1: every action paused, one by one: paused all day');
select is(private.paused_whole_day(pg_temp.id('a1'), pg_temp.id('e2'), '2027-03-17'), false,
  'PBA-2: one of two paused: not paused all day');
select is(pg_temp.asked('e1', '2027-03-14'), false, 'PBA-3: the 14th''s note, due on the 15th, isn''t asked of a buddy with every action paused');
select is(pg_temp.asked('e1', '2027-03-21'), true, 'PBA-4: the 21st''s note, due the day they''re back, is asked');
select is(pg_temp.asked('e2', '2027-03-15'), true, 'PBA-5: a buddy with an action still to tick, inside the same days, is asked, as now');
select is(pg_temp.asked('e3', '2027-03-17'), false, 'PBA-6: an admin''s full pause, as before (DEC-24)');

-- A note asked before the fix never blocks -------------------------------------------------------------------------------
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds) values
  (pg_temp.id('a1'), pg_temp.id('e1'), pg_temp.id('e0'), '2027-03-18', 'buddy_note', '2027-03-19 08:00+00', 120),
  (pg_temp.id('a1'), pg_temp.id('e2'), pg_temp.id('e0'), '2027-03-19', 'buddy_note', '2027-03-20 08:00+00', 120);
select is(pg_temp.overdue('e1', '2027-03-18', '2027-03-22 07:00+00'), 0, 'PBA-7: a note due while they were paused isn''t overdue when they return');
select is(pg_temp.overdue('e2', '2027-03-19', '2027-03-22 07:00+00'), 1, 'PBA-8: one due on a day with something to tick still is, as now');
-- 8am Lagos on the day they're back: the 21st's note (rightly asked, PBA-4) isn't due until 9am.
select set_config('wmt.test_now', '2027-03-22 07:00+00', true);
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('e1'), 'role', 'authenticated')::text, true);
set local role authenticated;
select lives_ok($$ select public.set_task_done('b8a00000-0000-4000-8000-0000000000c1', '2027-03-22', true, gen_random_uuid(), '2027-03-22 06:30+00', private.rules_now()) $$,
  'PBA-9: the morning they come back, they can tick');
reset role;
select set_config('wmt.test_now', '2027-03-19 22:05+00', true);
select is(private.close_member_day(pg_temp.id('a1'), pg_temp.id('e1'), '2027-03-19')::text, 'no_tasks',
  'PBA-10: their paused day closes with nothing to tick, not as a missed (blocked) day');
select is((select blocked from public.day_results where user_id = pg_temp.id('e1') and day = '2027-03-19'), false, 'PBA-11: and isn''t marked blocked');
select set_config('wmt.test_now', '2027-03-22 07:00+00', true);
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('e2'), 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$ select public.set_task_done('b8a00000-0000-4000-8000-0000000000c4', '2027-03-22', true, gen_random_uuid(), '2027-03-22 06:30+00', private.rules_now()) $$,
  'P0001', 'ticking_blocked', 'PBA-12: the buddy with something to tick, whose note is overdue, is still blocked, as now');
reset role;

-- What the family sees on the 17th (Reviewer 23:56) ---------------------------------------------------------------------
insert into auth.users (id, email) values (pg_temp.id('e4'), 'b8a-e4@example.test');
update public.profiles set first_name = 'Member', time_zone = 'Africa/Lagos' where id = pg_temp.id('e4');
insert into public.memberships (space_id, user_id, role, created_at) values (pg_temp.id('a1'), pg_temp.id('e4'), 'member', '2027-02-01 06:00+00');
update public.profiles set family_visibility_at = '2027-02-01 06:00+00' where id in (select pg_temp.id(x) from unnest(array['e0','e1','e2','e3','e4']) x);
update public.memberships set family_visibility_at = '2027-02-01 06:00+00' where space_id = pg_temp.id('a1');
-- The one nudging owes nothing (the XP gate gives nothing while something is overdue).
update public.miss_items set status = 'void' where owner_id = pg_temp.id('e0');
insert into public.buddy_families (id, space_id, name) values (pg_temp.id('f1'), pg_temp.id('a1'), 'Sample family');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select pg_temp.id('a1'), pg_temp.id('f1'), pg_temp.id(x), '2027-02-01' from unnest(array['e0','e1','e2','e3','e4']) x;
select set_config('wmt.test_now', '2027-03-17 10:00+00', true);
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('e0'), 'role', 'authenticated')::text, true);
set local role authenticated;
create temp table seen as
select x.value ->> 'user_id' as user_id, (x.value ->> 'paused')::boolean as paused
  from jsonb_path_query(public.family_space(pg_temp.id('a1'))::jsonb, '$.** ? (exists(@.user_id) && exists(@.paused))') x(value);
reset role;
create function pg_temp.paused_seen(p text) returns boolean language sql as $$ select paused from seen where user_id = pg_temp.id(p)::text limit 1 $$;
select is(pg_temp.paused_seen('e1'), true, 'PBA-13: the family sees someone with every action paused as paused');
select is(pg_temp.paused_seen('e3'), true, 'PBA-14: and an admin''s full pause, as before');
select is(pg_temp.paused_seen('e2'), false, 'PBA-15: never while one action is still open to tick');
select is(pg_temp.paused_seen('e4'), false, 'PBA-16: only pauses: nothing to tick for another reason reads as it does today');
select is(private.quiet_days(pg_temp.id('a1'), pg_temp.id('e1')), 0, 'PBA-17: not counted as quiet while paused action by action');
select is(private.quiet_days(pg_temp.id('a1'), pg_temp.id('e3')), 0, 'PBA-18: nor on a full pause, as before');
select is(private.quiet_days(pg_temp.id('a1'), pg_temp.id('e2')), 44, 'PBA-19: one action open: quiet since they joined, as now');
select is(private.quiet_days(pg_temp.id('a1'), pg_temp.id('e4')), 44, 'PBA-20: only pauses: no actions at all is counted as now');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('e0'), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.nudge_family_member(pg_temp.id('a1'), pg_temp.id(x)) from unnest(array['e1','e2','e3']) x;
reset role;
create function pg_temp.quiet_xp(p text) returns int language sql as $$
  select count(*)::int from public.xp_ledger where user_id = pg_temp.id('e0') and reason = 'quiet_check' and key like '%' || pg_temp.id(p) || '%' $$;
select is(pg_temp.quiet_xp('e1'), 0, 'PBA-21: nudging someone paused action by action gives no quiet-check XP');
select is(pg_temp.quiet_xp('e3'), 0, 'PBA-22: as for a full pause');
select is(pg_temp.quiet_xp('e2'), 1, 'PBA-23: nudging a quiet member with something to tick still gives it, as now');

select * from finish();
rollback;
