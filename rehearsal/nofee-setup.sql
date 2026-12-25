-- NO-FEE rehearsal (Reviewer, #830 25 Dec 08:56, item 1; from Claude 4's SOLO setup): made-up people ticking and paying while
-- 20270222870000 goes in. Local database only: psql -v members=600 -f rehearsal/nofee-setup.sql
-- 600 made-up members of WMT on example.test (made-up names, Lagos), in families of ten (five sisters, five brothers) with
-- buddies two by two, three actions each since 1 December, ticked most days, and each closed day's result. One made-up owner.
-- Nothing here is real. rehearsal.people numbers them for the timing scripts.
\set ON_ERROR_STOP on
begin;
create schema if not exists rehearsal;
create table rehearsal.people (n int primary key, id uuid not null, kind text not null default 'member');
grant usage on schema rehearsal to authenticated;
grant select on rehearsal.people to authenticated;
set local session_replication_role = replica;
select set_config('wmt.nofee_members', :'members', true);
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_n int := current_setting('wmt.nofee_members')::int;
  v_from date := date '2026-12-01';
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_owner uuid := gen_random_uuid();
begin
  if v_space is null then raise exception 'The WMT Space is missing'; end if;
  if exists (select 1 from auth.users where email not like '%@example.test' and email is not null) then
    raise exception 'This database has real addresses; this script is for a fresh local database only';
  end if;
  insert into rehearsal.people (n, id) select g, gen_random_uuid() from generate_series(1, v_n) g;
  insert into rehearsal.people (n, id, kind) values (0, v_owner, 'owner');
  insert into auth.users (id, email) select id, 'qa-nofee-' || n || '@example.test' from rehearsal.people;
  insert into public.profiles (id, first_name, gender, time_zone, family_visibility_at, adult_confirmed_at)
  select id, 'Test ' || n, case when n % 2 = 0 then 'sister' else 'brother' end, 'Africa/Lagos', now(), now() from rehearsal.people
  on conflict (id) do update set first_name = excluded.first_name, gender = excluded.gender, time_zone = excluded.time_zone,
    family_visibility_at = excluded.family_visibility_at, adult_confirmed_at = excluded.adult_confirmed_at;
  insert into public.memberships (space_id, user_id, role, status, created_at, family_visibility_at)
  select v_space, id, case when kind = 'owner' then 'owner' else 'member' end::space_role, 'active', v_from - 30, now() from rehearsal.people
  on conflict (user_id, space_id) do update set status = 'active', role = excluded.role;
  insert into public.onboarding (space_id, user_id, step, completed_at) select v_space, id, 6, now() from rehearsal.people
  on conflict (space_id, user_id) do update set step = 6, completed_at = now();
  insert into public.covenant_acceptances (space_id, user_id, version) select v_space, id, private.covenant_version() from rehearsal.people
  on conflict do nothing;
  insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
  select id, v_space, id, v_from, 'faith', 'Pray on time', 150, 'prayers' from rehearsal.people where kind = 'member';
  insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, at_time, must, amount, effective_from)
  select v_space, p.id, p.id, t.title, 'daily', t.anchor::public.time_anchor, t.at_time, t.must, 1, v_from
    from rehearsal.people p
    cross join (values ('Pray Fajr on time', 'at_time', time '05:20', true), ('Read 2 pages', 'after_fajr', null::time, false),
                       ('Walk', 'evening', null::time, false)) t(title, anchor, at_time, must)
   where p.kind = 'member';
  -- Ticks from 1 December to yesterday: most done, one member in twelve misses about one day in five.
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select v_space, t.id, t.owner_id, d::date, true, d + interval '20 hours', gen_random_uuid()
    from public.tasks t join rehearsal.people p on p.id = t.owner_id
    cross join generate_series(v_from, v_today - 1, interval '1 day') d
   where t.space_id = v_space and not (p.n % 12 = 0 and extract(day from d)::int % 5 = 0);
  insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, closed_at)
  select v_space, p.id, d::date, case when missed then 'missed' else 'perfect' end::day_status, 3, case when missed then 0 else 3 end,
         case when missed then 0 else 100 end, missed, d + interval '1 day'
    from rehearsal.people p cross join generate_series(v_from, v_today - 1, interval '1 day') d
    cross join lateral (select p.n % 12 = 0 and extract(day from d)::int % 5 = 0 as missed) m
   where p.kind = 'member';
  insert into public.member_stats (space_id, user_id, coins, xp, streak, best_streak, last_closed_day)
  select v_space, id, 120, 900, 5, 12, v_today - 1 from rehearsal.people where kind = 'member'
  on conflict (space_id, user_id) do nothing;
  -- Families of ten: five sisters and five brothers; buddies of the same kind, two by two, in each family.
  insert into public.buddy_families (id, space_id, name)
  select ('00000000-0000-4000-8000-' || lpad(f::text, 12, '0'))::uuid, v_space, 'Rehearsal ' || f from generate_series(1, (v_n + 9) / 10) f;
  insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
  select v_space, ('00000000-0000-4000-8000-' || lpad(((n - 1) / 10 + 1)::text, 12, '0'))::uuid, id, v_from - 20
    from rehearsal.people where kind = 'member';
  insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
  select v_space, x.family_id, least(x.user_id, x.next), greatest(x.user_id, x.next), 'buddy', v_from - 20
    from (select fm.family_id, fm.user_id, lead(fm.user_id) over w as next, row_number() over w as k
            from public.buddy_family_members fm join public.profiles pr on pr.id = fm.user_id
           where fm.space_id = v_space and fm.user_id in (select id from rehearsal.people)
          window w as (partition by fm.family_id, pr.gender order by fm.user_id)) x
   where x.next is not null and x.k % 2 = 1;
end $$;
commit;
analyze;
select count(*) filter (where kind = 'member') as members,
       (select count(*) from public.buddy_families where name like 'Rehearsal %') as families,
       (select count(*) from public.buddy_pairs where ended_on is null and kind = 'buddy') as buddy_pairs,
       (select count(*) from public.task_days) as ticks
  from rehearsal.people;
