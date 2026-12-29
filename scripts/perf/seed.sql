-- SLOW-LIST (Reviewer, #830 29 Dec 15:12): made-up people only, on a throwaway database (scripts/perf/run.sh).
-- psql -v members=1000: that many active members in one space (WMT), plus an owner. With 1,000 members: 112 families,
-- 1,500 saved places for 2027 (one for each member and 500 more who haven't joined), four monthly goals of five actions
-- each, and 90 closed days, each with its ticks (8 of 10 actions a day; every tenth member misses one day in ten).
-- The rules clock is Wednesday 20 January 2027, 21:00 Lagos; today's ticks are half in.
\set ON_ERROR_STOP on
do $$ begin
  if exists (select from public.memberships) then raise exception 'scripts/perf needs a fresh database'; end if;
end $$;
-- The real scheduler stays out of the made-up month.
update cron.job set active = false;
select set_config('wmt.test_now', '2027-01-20 21:00+01', false);
-- A family holds at most 10 (add_family_member), so about nine to a family, with room for one more.
select ceil(:members / 9.0)::int as families, round(:members * 1.5)::int as places \gset

-- The migrations make WMT's space; the seed uses it.
insert into public.spaces (slug, name) values ('wmt', 'We Move Tomorrow') on conflict (slug) do nothing;
select id as space from public.spaces where slug = 'wmt' \gset
insert into public.space_settings (space_id) values (:'space') on conflict do nothing;
update public.space_settings set default_time_zone = 'Africa/Lagos', lock_time = '23:00' where space_id = :'space';
update public.spaces set status = 'active', priced_at = '2026-10-01 00:00+00' where slug = 'wmt';
update public.space_settings set open_seasons = array['2027'] where space_id = :'space';
insert into public.member_plans (space_id, name, amount_kobo, trial_days)
values (:'space', 'Monthly', 500000, 10);

-- The owner, who is also the admin the admin pages are timed as.
insert into auth.users (id, email) values ('5f000000-0000-4000-8000-0000000000a1', 'perf-owner@example.test');
insert into public.memberships (space_id, user_id, role, created_at)
values (:'space', '5f000000-0000-4000-8000-0000000000a1', 'owner', '2026-10-01 08:00+01');

create temp table cohort as
select n, ('5f100000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid as member,
       'perf-' || n || '@example.test' as email, :'space'::uuid as space,
       1 + (n - 1) % :families as family
from generate_series(1, :members) n;
insert into auth.users (id, email) select member, email from cohort;
update public.profiles p set first_name = 'Member ' || c.n, gender = case when c.n % 2 = 0 then 'sister' else 'brother' end,
       adult_confirmed_at = '2026-10-20 08:00+01', time_zone = 'Africa/Lagos', push_enabled = true
from cohort c where p.id = c.member;
-- They joined on 20 October, so the five prayers are their actions from the 21st.
select set_config('wmt.test_now', '2026-10-20 08:00+01', false);
insert into public.memberships (space_id, user_id, created_at) select space, member, '2026-10-20 08:00+01' from cohort;
select set_config('wmt.test_now', '2027-01-20 21:00+01', false);
insert into public.onboarding (space_id, user_id, step, focus, blockers, completed_at)
select space, member, 6, array['quran'], array[]::text[], '2026-10-20 08:30+01' from cohort;

-- Saved places for 2027: every member's, and half as many again from people who haven't joined.
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus, created_at)
select :'space', '2027', 'Person ' || n,
       case when n <= :members then 'perf-' || n || '@example.test' else 'perf-place-' || n || '@example.test' end,
       '+23480' || lpad(n::text, 8, '0'), array['Qur’an'], '2026-12-20 20:00+01'
from generate_series(1, :places) n;

-- Families, and buddies in pairs inside each.
insert into public.buddy_families (id, space_id, name, created_at)
select ('5f200000-0000-4000-8000-' || lpad(f::text, 12, '0'))::uuid, :'space',
       'Family ' || f, '2026-10-20 09:00+01'
from generate_series(1, :families) f;
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select space, ('5f200000-0000-4000-8000-' || lpad(family::text, 12, '0'))::uuid, member, '2026-10-20' from cohort;
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, started_on)
select a.space, ('5f200000-0000-4000-8000-' || lpad(a.family::text, 12, '0'))::uuid, a.member, b.member, '2026-10-20'
from cohort a join cohort b on b.n = a.n + :families
where (a.n - 1) / :families % 2 = 0;

-- Four monthly goals (October to January), five actions each, ten a day across two goals.
create temp table actions as
select c.n, c.space, c.member, m::date as month, g, a,
       md5(c.n || ':goal:' || m::date || ':' || g)::uuid as goal,
       md5(c.n || ':task:' || m::date || ':' || g || ':' || a)::uuid as task
from cohort c
cross join generate_series(timestamp '2026-10-01', timestamp '2027-01-01', interval '1 month') m
cross join generate_series(1, 2) g
cross join generate_series(1, 5) a;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select goal, space, member, month, (case g when 1 then 'faith' else 'health' end)::public.pillar, 'Made-up goal ' || g, 30, 'days'
from actions where a = 1;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select task, space, member, goal, 'Made-up action ' || g || '.' || a, greatest(month, date '2026-10-21') from actions;

-- 90 closed days (21 October to 19 January), each tick reaching us as it was made, written as they stand after each close: the tick triggers only guard
-- against late or paused ticks and start a trial on the first one, so they're off for the history, for speed.
set session_replication_role = replica;
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, synced_at, mutation_id)
select a.space, a.task, a.member, d::date, true, (d::date + time '20:00') at time zone 'Africa/Lagos',
       (d::date + time '20:00') at time zone 'Africa/Lagos', gen_random_uuid()
from generate_series(date '2026-10-21', date '2027-01-19', interval '1 day') d
join actions a on a.month = date_trunc('month', d)::date
where ((a.g - 1) * 5 + a.a) <= case when a.n % 10 = 0 and (date '2027-01-20' - d::date) % 10 = 0 then 3 else 8 end;
-- And the five prayers, every day (on a missed day, two of them).
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, synced_at, mutation_id)
select t.space_id, t.id, t.owner_id, d::date, true, (d::date + time '19:00') at time zone 'Africa/Lagos',
       (d::date + time '19:00') at time zone 'Africa/Lagos', gen_random_uuid()
from public.tasks t join cohort c on c.member = t.owner_id
cross join generate_series(date '2026-10-21', date '2027-01-19', interval '1 day') d
where t.builtin is not null and t.effective_from <= d::date and (t.effective_to is null or t.effective_to > d::date)
  and not (c.n % 10 = 0 and (date '2027-01-20' - d::date) % 10 = 0 and t.builtin::text not in ('fajr', 'dhuhr'));
set session_replication_role = origin;
-- Today's ticks so far, as the app makes them: every other member has five in.
select set_config('wmt.test_now', '2027-01-20 20:30+01', false);
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select space, task, member, date '2027-01-20', true, '2027-01-20 20:00+01', gen_random_uuid()
from actions where month = date '2027-01-01' and n % 2 = 0 and ((g - 1) * 5 + a) <= 5;
-- The closed days' results, one member at a time, as the close writes them (Reviewer, #830 29 Dec 17:23): their triggers
-- run as they do at night, so a family that all met gets its XP once, from its last member, and each day gets its lock mark.
-- (Written in one statement, every row's trigger saw the whole family met and awarded XP again: 18 ms a row, not real.)
do $$
declare d date; r record;
begin
  for i in reverse 90..1 loop
    d := date '2027-01-20' - i;
    perform set_config('wmt.test_now', (d + 1)::text || ' 00:05+01', true);
    for r in select c.space, c.member, c.n from cohort c order by c.n loop
      insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, closed_at)
      values (r.space, r.member, d,
              (case when r.n % 10 = 0 and i % 10 = 0 then 'missed' else 'met' end)::public.day_status, 10,
              case when r.n % 10 = 0 and i % 10 = 0 then 3 else 8 end,
              case when r.n % 10 = 0 and i % 10 = 0 then 30 else 80 end,
              (d + time '23:00') at time zone 'Africa/Lagos');
    end loop;
  end loop;
end $$;
select set_config('wmt.test_now', '2027-01-20 21:00+01', false);
insert into public.member_stats (space_id, user_id, coins, xp, streak, best_streak, last_closed_day)
select space, member, 120, 900, case when n % 10 = 0 then 9 else 90 end, 90, date '2027-01-19' from cohort
on conflict (space_id, user_id) do update set coins = excluded.coins, xp = excluded.xp, streak = excluded.streak,
  best_streak = excluded.best_streak, last_closed_day = excluded.last_closed_day;
insert into public.coin_ledger (space_id, user_id, amount, reason, key)
select space, member, 120, 'Made-up opening balance', 'perf-opening' from cohort;

-- Ten newcomers who joined yesterday and wait for a family (the admin's list).
select set_config('wmt.test_now', '2027-01-19 20:00+01', false);
insert into auth.users (id, email)
select ('5f400000-0000-4000-8000-' || lpad(k::text, 12, '0'))::uuid, 'perf-new-' || k || '@example.test' from generate_series(1, 10) k;
update public.profiles set first_name = 'Newcomer', gender = 'brother', adult_confirmed_at = '2027-01-19 20:00+01', time_zone = 'Africa/Lagos'
where id::text like '5f400000-%';
insert into public.memberships (space_id, user_id, created_at)
select :'space', ('5f400000-0000-4000-8000-' || lpad(k::text, 12, '0'))::uuid, '2027-01-19 20:00+01' from generate_series(1, 10) k;
select set_config('wmt.test_now', '2027-01-20 21:00+01', false);

-- January's season, and Goal-Setting Night's registrations (three in ten members).
insert into public.seasons (id, space_id, title, rule, starts_on, ends_on)
values ('5f300000-0000-4000-8000-000000000001', :'space', 'January 2027', 'Made-up rule', '2027-01-01', '2027-01-31');
insert into public.event_registrations (event_key, first_name, email, whatsapp, source)
select key, 'Member ' || c.n, c.email, '+23480' || lpad(c.n::text, 8, '0'), 'web'
from public.events cross join cohort c where c.n % 10 < 3
on conflict do nothing;

-- A month of notifications each, most of them read.
insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, read_at, created_at)
select c.space, c.member, 'system', 'Made-up', 'Made-up', '/today', 'perf-' || c.n || '-' || i,
       case when i > 3 then now() end, '2027-01-20 08:00+01'::timestamptz - make_interval(days => i)
from cohort c cross join generate_series(1, 30) i;

analyze;
select count(*) as members from public.memberships where role = 'member';
