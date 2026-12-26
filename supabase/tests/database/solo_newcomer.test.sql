-- SOLO (920000) on top of NEWCOMERS (890000, 891000) (Reviewer, #830 25 Dec 15:41): a solo member who signs up after
-- 26 December. Made-up people in a group of their own, whose open season 2027 starts on 1 January.
--   n signs up on Sun 27 December, accepts, is made solo and paired with b, a solo sister who has counted since November.
--   n practises from Monday 28 December; her first counted day is Friday 1 January.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(16);

create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('92000000-0000-4000-8000-' || lpad(k, 12, '0'))::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select pg_temp.u('900') $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(k text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(k), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.waiting(what text) returns int language sql as $$
  select (private.admin_waiting(pg_temp.s(), pg_temp.u('1')) ->> what)::int $$;
create temp table got (what text primary key, v jsonb);
grant all on got to authenticated;

select pg_temp.at('2026-11-10 09:00+00');
insert into auth.users (id, email) select pg_temp.u(k), 'sn-' || k || '@example.test' from unnest(array['1', '2', '3']) k;
update public.profiles set gender = 'sister', first_name = 'Test', time_zone = 'Africa/Lagos', family_visibility_at = now()
 where id in (select pg_temp.u(k) from unnest(array['1', '2', '3']) k);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'sn-one', 'Solo newcomer, disposable');
insert into public.space_settings (space_id, salah_built_in, miss_pledge_kobo, use_member_time_zone, open_seasons)
values (pg_temp.s(), true, 500000, true, '{}');
insert into public.member_plans (space_id, name, amount_kobo, trial_days, active) values (pg_temp.s(), 'Monthly', 500000, 10, true);
insert into public.memberships (space_id, user_id, role) values (pg_temp.s(), pg_temp.u('1'), 'owner');
insert into private.season_first_days (space_id, season, first_day, signups_from) values (pg_temp.s(), '2027', '2027-01-01', '2026-12-26');
-- b ('2'): a member since November, solo, counting.
insert into public.memberships (space_id, user_id, role, created_at) values (pg_temp.s(), pg_temp.u('2'), 'member', '2026-11-10');
update public.memberships set solo_since = '2026-11-20' where space_id = pg_temp.s() and user_id = pg_temp.u('2');
-- A family elsewhere in the group, so "no family" is counted at all (LAUNCH-EVENING).
insert into auth.users (id, email) values (pg_temp.u('4'), 'sn-4@example.test');
update public.profiles set gender = 'sister', first_name = 'Test', time_zone = 'Africa/Lagos' where id = pg_temp.u('4');
insert into public.memberships (space_id, user_id, role, created_at) values (pg_temp.s(), pg_temp.u('4'), 'member', '2026-11-10');
insert into public.buddy_families (id, space_id, name) values (pg_temp.u('901'), pg_temp.s(), 'F1');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values (pg_temp.s(), pg_temp.u('901'), pg_temp.u('4'), '2026-11-11');

-- Sunday 27 December: the season is open; n ('3') signs up.
select pg_temp.at('2026-12-27 09:00+00');
update public.space_settings set open_seasons = '{2027}' where space_id = pg_temp.s();
select private.join_membership(pg_temp.s(), pg_temp.u('3'), 'member', '{}'::jsonb, null, null);
select is(pg_temp.waiting('not_set_up'), 1, 'SN-1: before she accepts, admins see one who hasn''t finished setting up');
select is(pg_temp.waiting('no_family'), 0, 'SN-2: and nobody waiting for a family (she isn''t set up)');
select pg_temp.act_as('3');
select public.accept_covenant(pg_temp.s());
reset role;
select is(pg_temp.waiting('no_family'), 1, 'SN-3: set up, with no family and not solo: waiting for a family');
select pg_temp.act_as('1');
select public.set_member_solo(pg_temp.s(), pg_temp.u('3'), true);
reset role;
select is(pg_temp.waiting('no_family'), 0, 'SN-4: made solo: not waiting for a family (SOLO on top of NEWCOMERS)');
select is((select why from private.no_buddy(pg_temp.s()) where user_id = pg_temp.u('3')), 'pair', 'SN-5: a solo member with no buddy is the admin''s to pair');
select pg_temp.act_as('1');
select public.pair_buddies(pg_temp.s(), pg_temp.u('3'), pg_temp.u('2'));
reset role;
select is((select count(*)::int from private.no_buddy(pg_temp.s()) where user_id in (pg_temp.u('2'), pg_temp.u('3'))), 0, 'SN-6: paired: neither is waiting');
select is(private.first_counted_day(pg_temp.s(), pg_temp.u('3')), '2027-01-01'::date, 'SN-7: solo or not, her first counted day is 1 January');

-- Monday 28 December, 8pm: practising.
insert into public.tasks (space_id, owner_id, builtin, title, schedule, anchor, must, effective_from)
select pg_temp.s(), pg_temp.u('3'), 'fajr', 'Fajr', 'daily', 'after_fajr', true, '2026-12-27'
 where not exists (select 1 from public.tasks t where t.owner_id = pg_temp.u('3') and t.builtin = 'fajr' and t.effective_to is null);
select pg_temp.at('2026-12-28 19:00+00');
select cmp_ok((select count(*)::int from private.tasks_on(pg_temp.s(), pg_temp.u('3'), '2026-12-28')), '>', 0, 'SN-8: her actions show while she practises');
select is(private.counts_on(pg_temp.s(), pg_temp.u('3'), '2026-12-28'), false, 'SN-9: and the day doesn''t count');
select pg_temp.act_as('3');
select public.set_task_done((select id from public.tasks where owner_id = pg_temp.u('3') and builtin = 'fajr' and effective_to is null), '2026-12-28', true, gen_random_uuid(), now());
reset role;
select is((select array[free_from::text, trial_ends_at::text] from public.subscriptions where user_id = pg_temp.u('3')),
  array['2027-01-01', private.lock_at(pg_temp.s(), pg_temp.u('3'), '2027-01-10')::text], 'SN-10: a practice tick: her 10 days run 1 to 10 January (891000)');
insert into got values ('b sees', private.buddy_card(pg_temp.s(), pg_temp.u('2')));
select is((select v ->> 'user_id' from got where what = 'b sees'), pg_temp.u('3')::text, 'SN-11: her solo buddy sees her, from outside any family');
select is((select (v ->> 'same_family')::boolean from got where what = 'b sees'), false, 'SN-12: with no family named');
select pg_temp.at('2026-12-29 07:00+00');
select is(private.close_member_day(pg_temp.s(), pg_temp.u('3'), '2026-12-28')::text, 'no_tasks', 'SN-13: the practice day closes as nothing to count');
select is((select count(*)::int from public.miss_items where owner_id in (pg_temp.u('2'), pg_temp.u('3')) and status <> 'void'), 0,
  'SN-14: and nobody owes anything for it, her buddy included');

-- Friday 1 January: it counts.
select pg_temp.at('2027-01-01 19:00+00');
select is(private.counts_on(pg_temp.s(), pg_temp.u('3'), '2027-01-01'), true, 'SN-15: from 1 January her days count');
select is(pg_temp.waiting('no_family'), 0, 'SN-16: and she is still not waiting for a family');

select * from finish();
rollback;
