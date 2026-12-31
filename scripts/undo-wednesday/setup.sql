-- Made-up members in the group the migrations make (slug "wmt", so the prayers' date files find it; no members of its own on
-- a fresh database): WMT's rules, the five prayers built in, a N5,000 month. 01 the owner, 02 an admin, 11 to 17, 19 and 20 members (19 keeps Kuala Lumpur's
-- time); 18 and 21 join later. Their week behind them is counted, so nothing is owed going in.
begin;
select pg_temp.at('2026-12-01 09:00+00');
insert into auth.users (id, email) select pg_temp.u(p), 'undo-wed-' || p || '@example.test' from unnest(array['01','02','11','12','13','14','15','16','17','19','20']) p;
update public.profiles p set first_name = 'Made-up', gender = 'brother', adult_confirmed_at = '2026-12-01 09:00+00',
       time_zone = case when p.id = pg_temp.u('19') then 'Asia/Kuala_Lumpur' else 'Africa/Lagos' end
 where p.id::text like 'ab0d0000-%';
insert into public.memberships (space_id, user_id, created_at, role, family_visibility_at)
select pg_temp.s(), pg_temp.u(p), '2026-12-01 09:00+00', (case p when '01' then 'owner' when '02' then 'admin' else 'member' end)::public.space_role, '2026-12-01 09:00+00'
  from unnest(array['01','02','11','12','13','14','15','16','17','19','20']) p;
update public.tasks set effective_from = '2026-12-02' where space_id = pg_temp.s() and builtin is not null;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select gen_random_uuid(), pg_temp.s(), pg_temp.u(p), m::date, 'faith', 'Goal', 30, 'days'
  from unnest(array['01','02','11','12','13','14','15','16','17','19','20']) p cross join (values ('2026-12-01'), ('2027-01-01')) v (m);
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, amount)
select g.space_id, g.owner_id, g.id, 'Action ' || x, g.month, 1 from public.goals g cross join generate_series(1, 3) x where g.space_id = pg_temp.s();
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
select pg_temp.s(), pg_temp.u(p), d::date, 'met', 8, 8, 100, false, false
  from unnest(array['01','02','11','12','13','14','15','16','17','19','20']) p cross join generate_series(date '2026-12-21', date '2026-12-27', interval '1 day') d;
-- Fees: paid to 20 January, except 16 (due 29 December) and 20 (due 2 January), both by link.
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, created_at)
select pg_temp.s(), pg_temp.u(p), pg_temp.plan(), 'active', e - interval '1 month', e, e, '2026-12-01 09:00+00'
  from (select p, case p when '16' then timestamptz '2026-12-29 10:00+00' when '20' then timestamptz '2027-01-02 10:00+00' else timestamptz '2027-01-20 10:00+00' end as e
          from unnest(array['01','02','11','12','13','14','15','16','17','19','20']) p) x;
-- The coach, open for 17, with one answer to report (as coach_reports.test.sql makes them).
update public.platform_flags set enabled = true where key in ('coach', 'coach_report');
insert into private.coach_people (user_id) values (pg_temp.u('17'));
insert into public.coach_consents (user_id, version, adult) values (pg_temp.u('17'), '2026-12-28', true);
insert into public.coach_sessions (id, space_id, user_id, month) values (pg_temp.u('c1'), pg_temp.s(), pg_temp.u('17'), '2026-12-01');
insert into public.coach_turns (id, session_id, space_id, user_id, said, reply)
values (pg_temp.u('d1'), pg_temp.u('c1'), pg_temp.s(), pg_temp.u('17'), 'Made-up words', '{"kind":"ask","say":"When are you free?","choices":[]}');
select private.refresh_streak(pg_temp.s(), m.user_id) is null from public.memberships m where m.space_id = pg_temp.s();
commit;
