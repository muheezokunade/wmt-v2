-- ADMIN-WEEKEND: made-up members only, in the group the migrations make (slug "wmt"). Ids aa0d0000-…-000000000NNN.
--   001 the owner (the walk's admin), 002 an admin (approves pauses).
--   101-150 members with December goals (3 actions) that carry into January by the app's own sweep; 101-130 came over
--           with the move on 20 December (their 14-19 December ticks are the move's copies). Even numbers are sisters.
--   201-210 members with no goals yet (the five prayers only).
--   301-305 paused 28-31 December, back on 1 January, December goals.
--   401-420 brand new: they join on 31 December or 1 January (run.sql).
begin;
select pg_temp.at('2026-12-01 09:00+00');
create temp table cast_ as
select p, case when p in ('001', '002') then p::int else p::int end as n from unnest(
  array['001','002'] || array(select g::text from generate_series(101, 150) g) || array(select g::text from generate_series(201, 210) g)
  || array(select g::text from generate_series(301, 305) g)) p;
insert into auth.users (id, email) select pg_temp.u(p), 'admin-wkd-' || p || '@example.test' from cast_;
update public.profiles pr set first_name = pg_temp.name(c.p), adult_confirmed_at = '2026-12-01 09:00+00', time_zone = 'Africa/Lagos',
       gender = case when c.p::int % 2 = 0 and c.p not in ('002') then 'sister' else 'brother' end
  from cast_ c where pr.id = pg_temp.u(c.p);
insert into public.memberships (space_id, user_id, created_at, role, family_visibility_at)
select pg_temp.s(), pg_temp.u(p), '2026-12-01 09:00+00', (case p when '001' then 'owner' when '002' then 'admin' else 'member' end)::public.space_role, '2026-12-01 09:00+00'
  from cast_;
-- They accepted December's rules and finished Welcome on 1 December.
insert into public.covenant_acceptances (space_id, user_id, version, accepted_at)
select pg_temp.s(), pg_temp.u(p), '2026-12', '2026-12-01 09:00+00' from cast_;
insert into public.onboarding (space_id, user_id, step, completed_at)
select pg_temp.s(), pg_temp.u(p), 6, '2026-12-01 09:00+00' from cast_;
update public.tasks set effective_from = '2026-12-02' where space_id = pg_temp.s() and builtin is not null;
-- December goals only: January's come from the app's carry on 31 December.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select gen_random_uuid(), pg_temp.s(), pg_temp.u(p), '2026-12-01', 'faith', 'Goal', 30, 'days' from cast_ where p not between '201' and '210';
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, amount)
select g.space_id, g.owner_id, g.id, 'Action ' || x, '2026-12-02', 1 from public.goals g cross join generate_series(1, 3) x where g.space_id = pg_temp.s();
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
select pg_temp.s(), pg_temp.u(p), d::date, 'met', case when p between '201' and '210' then 5 else 8 end, case when p between '201' and '210' then 5 else 8 end, 100, false, false
  from cast_ cross join generate_series(date '2026-12-14', date '2026-12-27', interval '1 day') d;
-- Families of eight or nine, brothers' and sisters' apart, made on 1 December; buddies in pairs of the same gender inside each.
-- The owner and the admin aren't in one.
create temp table fam as
select p, g, (r - 1) / 9 as f, r from (
  select c.p, pr.gender as g, row_number() over (partition by pr.gender order by c.p) as r
    from cast_ c join public.profiles pr on pr.id = pg_temp.u(c.p) where c.p not in ('001', '002')) x;
insert into public.buddy_families (id, space_id, name, created_at)
select distinct pg_temp.u('8' || case g when 'brother' then '1' else '2' end || f), pg_temp.s(),
       'Family ' || case g when 'brother' then 'B' else 'S' end || (f + 1), timestamptz '2026-12-01 09:00+00' from fam;
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select pg_temp.s(), pg_temp.u('8' || case g when 'brother' then '1' else '2' end || f), pg_temp.u(p), '2026-12-01' from fam;
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
select pg_temp.s(), pg_temp.u('8' || case a.g when 'brother' then '1' else '2' end || a.f), pg_temp.u(a.p), pg_temp.u(b.p), 'buddy', '2026-12-01'
  from fam a join fam b on b.g = a.g and b.f = a.f and b.r = a.r + 1 where a.r % 2 = 1;
-- Fees: paid to 20 January, except four who pay by link: 140 due 31 Dec (pays on the 1st), 141 due 1 Jan and 143 due 2 Jan
-- (don't pay), 142 due 1 Jan (pays on the 2nd, after the walk).
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, created_at)
select pg_temp.s(), pg_temp.u(p), pg_temp.plan(), 'active', e - interval '1 month', e, e, '2026-12-01 09:00+00'
  from (select p, case p when '140' then timestamptz '2026-12-31 10:00+00' when '141' then timestamptz '2027-01-01 10:00+00'
                         when '142' then timestamptz '2027-01-01 10:00+00' when '143' then timestamptz '2027-01-02 10:00+00'
                         else timestamptz '2027-01-20 10:00+00' end as e from cast_) x;
-- The move (20 December, 23:00 Lagos): 101-130's ticks for 14-19 December came over from the old app, saved at the
-- moment of the move with the move's mutation ids, each with its old check-in.
create temp table moved as select p, pg_temp.u(p) as user_id, gen_random_uuid() as old_id from cast_ where p between '101' and '130';
insert into migration.id_map (old_table, old_id, new_id, moved_at) select 'users', old_id::text, user_id, '2026-12-20 23:00+01' from moved;
create temp table copies as
select t.id as task_id, d::date as day, gen_random_uuid() as checkin, mv.old_id, mv.user_id, (d::date + time '20:00') at time zone 'Africa/Lagos' as ticked_at
  from moved mv join public.tasks t on t.owner_id = mv.user_id and t.space_id = pg_temp.s()
  cross join generate_series(date '2026-12-14', date '2026-12-19', interval '1 day') d;
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at)
select checkin, gen_random_uuid(), old_id, day, true, ticked_at from copies;
set local session_replication_role = replica;  -- as the move left them
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, synced_at, mutation_id)
select pg_temp.s(), task_id, user_id, day, true, ticked_at, '2026-12-20 23:00+01', migration.stable_uuid('checkin:' || checkin) from copies;
set local session_replication_role = origin;
-- 301-305 ask on 20 December to pause 28-31 December; the admin approves half an hour later.
select pg_temp.at('2026-12-20 09:00+00');
select p, pg_temp.pause(p, '2026-12-28', '2026-12-31') from unnest(array['301','302','303','304','305']) p;
select private.refresh_streak(pg_temp.s(), m.user_id) is null from public.memberships m where m.space_id = pg_temp.s();
commit;
