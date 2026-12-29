-- LEADERBOARD-FAST (Reviewer, #830 29 Dec 16:13 and 17:11): private.group_day reads the space's actions for the day once and
-- works out the time zones together. This holds the whole answer against the version before it (kept below as
-- pg_temp.old_group_day), for both test spaces, every day from 19 to 24 December, at five clock times, with the five
-- prayers apart off and on. Made-up people: leaderboard.test.sql's, plus a member moving from Toronto to London, a free day,
-- a space whose own zone is used, and a space with no settings row.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(6);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$ select ('71000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
set local session_replication_role = replica; -- the rows as they'd stand; their own rules are tested elsewhere
insert into auth.users (id, email) select pg_temp.u(n), 'board-' || n || '@example.test' from generate_series(1, 15) n;
insert into public.spaces (id, slug, name) values (pg_temp.u(101), 'board', 'BOARD, disposable'), (pg_temp.u(102), 'board-2', 'BOARD 2, disposable');
insert into public.space_settings (space_id) values (pg_temp.u(101)), (pg_temp.u(102));
update public.space_settings set salah_built_in = true, use_member_time_zone = true, daily_standard_pct = 80 where space_id = pg_temp.u(101);
insert into public.profiles (id, first_name, gender, time_zone, leaderboard_hidden)
  select pg_temp.u(n), name, 'sister', tz, hidden from (values
    (1, 'Aisha', 'Africa/Lagos', false), (2, 'Bilal', 'Africa/Lagos', false), (3, 'Cala', 'America/Toronto', false),
    (4, 'Dawud', 'Africa/Lagos', false), (5, 'Esther', 'Africa/Lagos', false), (6, 'Farida', 'Africa/Lagos', false),
    (7, 'Aaliyah', 'Africa/Lagos', true), (8, 'Other', 'Africa/Lagos', false), (9, 'Gone', 'Africa/Lagos', false),
    (10, 'Jamal', 'Africa/Lagos', false), (11, 'Kabir', 'Africa/Lagos', false), (12, 'Latif', 'Africa/Lagos', false),
    (13, 'Musa', 'Africa/Lagos', false), (14, 'Nana', 'Africa/Lagos', false), (15, 'Omar', 'Africa/Lagos', false)) v(n, name, tz, hidden)
  on conflict (id) do update set first_name = excluded.first_name, gender = excluded.gender, time_zone = excluded.time_zone, leaderboard_hidden = excluded.leaderboard_hidden;
insert into public.memberships (space_id, user_id, status, created_at)
  select pg_temp.u(case n when 8 then 102 else 101 end), pg_temp.u(n), case n when 9 then 'left' else 'active' end, '2026-11-01' from generate_series(1, 15) n
  on conflict do nothing;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
  select pg_temp.u(200 + n), pg_temp.u(case n when 8 then 102 else 101 end), pg_temp.u(n), '2026-12-01', 'health', 'Goal ' || n, 30, 'days' from generate_series(1, 15) n where n <> 12;
-- Two actions each: 300 + n and 400 + n. Farida has a third she has marked for her excused days.
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, anchor, amount, effective_from)
  select pg_temp.u(k + n), pg_temp.u(case n when 8 then 102 else 101 end), pg_temp.u(n), pg_temp.u(200 + n), pg_temp.u(k + n), 'Action ' || k, 'daily', 'any_time', 1, '2026-12-01'
    from generate_series(1, 15) n, (values (300), (400)) v(k) where n <> 12;
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, anchor, excused, amount, effective_from) values
  (pg_temp.u(506), pg_temp.u(101), pg_temp.u(6), pg_temp.u(206), pg_temp.u(506), 'Marked', 'daily', 'any_time', true, 1, '2026-12-01');
-- Things that must not count for Aisha: an ended action, a dropped goal, last month, only on weekends (Wednesday today).
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, dropped_from) values
  (pg_temp.u(601), pg_temp.u(101), pg_temp.u(1), '2026-12-01', 'work', 'Dropped', 30, 'days', '2026-12-10'),
  (pg_temp.u(602), pg_temp.u(101), pg_temp.u(1), '2026-11-01', 'work', 'Last month', 30, 'days', null);
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, days, anchor, amount, effective_from, effective_to) values
  (pg_temp.u(611), pg_temp.u(101), pg_temp.u(1), pg_temp.u(601), pg_temp.u(611), 'Dropped', 'daily', null, 'any_time', 1, '2026-12-01', null),
  (pg_temp.u(612), pg_temp.u(101), pg_temp.u(1), pg_temp.u(602), pg_temp.u(612), 'November', 'daily', null, 'any_time', 1, '2026-11-01', null),
  (pg_temp.u(613), pg_temp.u(101), pg_temp.u(1), pg_temp.u(201), pg_temp.u(613), 'Ended', 'daily', null, 'any_time', 1, '2026-12-01', '2026-12-20'),
  (pg_temp.u(614), pg_temp.u(101), pg_temp.u(1), pg_temp.u(201), pg_temp.u(614), 'Weekend', 'days', '{0,6}', 'any_time', 1, '2026-12-01', null);
-- Musa also has a built-in prayer.
insert into public.tasks (id, space_id, owner_id, series_id, title, schedule, anchor, builtin, amount, effective_from) values
  (pg_temp.u(713), pg_temp.u(101), pg_temp.u(13), pg_temp.u(713), 'Fajr', 'daily', 'any_time', 'fajr', 1, '2026-12-01');

insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select pg_temp.u(101), pg_temp.u(t), pg_temp.u(o), '2026-12-23', done, at, gen_random_uuid() from (values
    (301, 1, true, '2026-12-23 08:00+00'::timestamptz), (401, 1, false, '2026-12-23 08:10+00'),
    (302, 2, true, '2026-12-23 05:00+00'), (402, 2, true, '2026-12-23 09:00+00'),       -- all done at 10:00am in Lagos
    (303, 3, true, '2026-12-23 12:00+00'), (403, 3, true, '2026-12-23 14:30+00'),       -- all done at 9:30am in Toronto
    (304, 4, true, '2026-12-23 08:00+00'), (305, 5, true, '2026-12-23 08:00+00'),
    (306, 6, true, '2026-12-23 08:00+00'), (406, 6, true, '2026-12-23 11:00+00'),       -- the marked one is set aside
    (307, 7, true, '2026-12-23 08:00+00'), (310, 10, true, '2026-12-23 12:15+00'),
    (311, 11, true, '2026-12-23 08:00+00'), (313, 13, true, '2026-12-23 08:00+00'), (713, 13, true, '2026-12-23 08:00+00')) v(t, o, done, at);
insert into public.leave_days (space_id, user_id, day) values (pg_temp.u(101), pg_temp.u(4), '2026-12-23');
insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.u(101), pg_temp.u(5), '2026-12-20', '2026-12-30');
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u(6), '2026-12-22', '2026-12-28');
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, series_ids, reason, status, effective_from) values
  (pg_temp.u(101), pg_temp.u(10), '2026-12-22', '2026-12-28', false, array[pg_temp.u(410)], 'A made-up reason that is long enough.', 'approved', '2026-12-22');
insert into private.rules_first (space_id, user_id, since, first_day) values (pg_temp.u(101), pg_temp.u(11), '2026-12-01', null);

insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
  select pg_temp.u(101), pg_temp.u(o), day::date, status::public.day_status, 2, 2, pct from (values
    (1, '2026-12-19', 'met', 80), (1, '2026-12-20', 'missed', 50), (1, '2026-12-21', 'met', 85), (1, '2026-12-22', 'perfect', 100),
    (2, '2026-12-20', 'missed', 40), (2, '2026-12-21', 'missed', 20), (2, '2026-12-22', 'missed', 0),
    (3, '2026-12-20', 'met', 90), (3, '2026-12-21', 'met', 90), (3, '2026-12-22', 'pardoned', 10),
    (4, '2026-12-21', 'leave', 0), (4, '2026-12-22', 'free', 0), (5, '2026-12-22', 'paused', 0),
    (7, '2026-12-22', 'missed', 30), (13, '2026-11-30', 'missed', 30),
    (5, '2026-12-19', 'met', 90)) v(o, day, status, pct);   -- Esther, before her pause
-- More: Cala moves from Toronto to London from 22 December; a free day on the 24th; space 102 has no settings row.
update public.profiles set time_zone_next = 'Europe/London', time_zone_from = '2026-12-22' where id = pg_temp.u(3);
insert into public.free_days (space_id, day, reason) values (pg_temp.u(101), '2026-12-24', 'A made-up free day');
-- The rows stay as they'd stand (replica, as the set-up above): the prayers-apart date guard is tested elsewhere.

create function pg_temp.old_group_day(p_space uuid, p_day date)
returns table (user_id uuid, pct integer, done integer, total integer, finished boolean, started boolean)
language sql stable set search_path = ''
as $$
  with apart as (
    select private.prayers_apart_on(p_space, p_day) as on
  ), everyone as (
    select m.user_id, private.member_time_zone(p_space, m.user_id) as tz
      from public.memberships m
     where m.space_id = p_space and m.status = 'active'
  ), who as (
    select e.user_id, e.tz, r.status, r.pct
      from everyone e
      left join public.day_results r on r.space_id = p_space and r.user_id = e.user_id and r.day = p_day
  ), open_now as materialized (
    -- Not closed yet: today where they live, or yesterday until the close reaches them.
    select w.user_id from who w
     where w.status is null
       and p_day between (private.rules_now() at time zone w.tz)::date - 1 and (private.rules_now() at time zone w.tz)::date
       and not exists (select 1 from public.free_days f where f.space_id = p_space and f.day = p_day)
       and not exists (select 1 from public.pauses z where z.space_id = p_space and z.user_id = w.user_id
                          and z.cancelled_at is null and p_day between z.start_day and z.end_day)
       and not exists (select 1 from public.leave_days l where l.space_id = p_space and l.user_id = w.user_id
                          and l.day = p_day and l.status = 'booked')
       and private.counts_on(p_space, w.user_id, p_day)
  ), actions as (
    select t.owner_id, t.id, coalesce(t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha'), false) as prayer
      from open_now o
      join public.tasks t on t.owner_id = o.user_id
      left join public.goals g on g.id = t.goal_id
     where t.space_id = p_space and t.builtin is distinct from 'taraweeh'
       and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
       and case when t.builtin is not null
                then coalesce((select s.salah_built_in from public.space_settings s where s.space_id = p_space), false)
                else g.month = date_trunc('month', p_day)::date and (g.dropped_from is null or p_day < g.dropped_from) end
       and case t.schedule when 'daily' then true
                           when 'weekdays' then extract(isodow from p_day) between 1 and 5
                           else extract(dow from p_day)::smallint = any (t.days) end
       and not (t.excused and exists (select 1 from public.excused_periods e where e.user_id = t.owner_id
                                        and e.starts_on <= p_day and p_day < coalesce(e.ended_early_on, e.ends_on)))
       and not exists (select 1 from public.pause_requests q where q.space_id = p_space and q.user_id = t.owner_id
                          and q.status = 'approved' and not q.all_actions
                          and p_day between q.effective_from and q.end_day and t.series_id = any (q.series_ids))
  ), live as (
    select a.owner_id, count(*) as total, count(*) filter (where d.done) as done,
           count(*) filter (where not a.prayer) as own_total, count(*) filter (where not a.prayer and d.done) as own_done,
           -- As prayers_apart_counts: prayers aren't due on excused days.
           case when private.is_excused(a.owner_id, p_day) then 0 else count(*) filter (where a.prayer) end as due,
           case when private.is_excused(a.owner_id, p_day) then 0 else count(*) filter (where a.prayer and d.done) end as prayers_done,
           (select x.on from apart x) and private.is_first_prayer_day(p_space, a.owner_id, p_day) as first_day
      from actions a
      left join public.task_days d on d.task_id = a.id and d.day = p_day
     group by a.owner_id
  ), open_day as (
    select l.owner_id,
           case when not (select x.on from apart x) then floor(l.done * 100.0 / l.total)::integer
                when l.own_total = 0 and l.due = 0 then null
                when l.own_total > 0 then floor(l.own_done * 100.0 / l.own_total)::integer
                when l.prayers_done = l.due then 100 else 0 end as pct,
           case when (select x.on from apart x) then l.own_done else l.done end::integer as done,
           case when (select x.on from apart x) then l.own_total else l.total end::integer as total,
           case when not (select x.on from apart x) then l.done = l.total
                when l.own_total > 0 then l.own_done = l.own_total and (l.prayers_done = l.due or l.first_day)
                else l.due > 0 and l.prayers_done = l.due end as finished,
           case when (select x.on from apart x) then l.own_done + l.prayers_done > 0 else l.done > 0 end as started
      from live l
  )
  select w.user_id,
         case when w.status in ('perfect', 'met', 'missed') then w.pct::integer
              when w.status is null then o.pct end,
         -- Today's own count, for "one more tick takes you to …": only while the day is open.
         case when w.status is null and o.pct is not null then o.done end,
         case when w.status is null and o.pct is not null then o.total end,
         case when w.status is null then o.pct is not null and o.finished else w.status = 'perfect' end,
         case when w.status is null then o.pct is not null and o.started end
    from who w
    left join open_day o on o.owner_id = w.user_id
$$;

create function pg_temp.answers(p_new boolean) returns text language plpgsql as $f$
declare v text := ''; n text; s uuid; d date;
begin
  foreach n in array array['2026-12-20 12:00+00', '2026-12-23 04:00+00', '2026-12-23 17:00+00', '2026-12-23 23:30+00', '2026-12-24 05:00+00'] loop
    perform set_config('wmt.test_now', n, true);
    foreach s in array array[pg_temp.u(101), pg_temp.u(102)] loop
      for d in select generate_series('2026-12-19'::date, '2026-12-24', '1 day')::date loop
        v := v || n || ' ' || d || ' ' || coalesce((
          select string_agg(g.user_id || ',' || coalesce(g.pct::text, '-') || ',' || coalesce(g.done::text, '-') || ',' || coalesce(g.total::text, '-')
                            || ',' || coalesce(g.finished::text, '-') || ',' || coalesce(g.started::text, '-'), ';' order by g.user_id)
            from (select * from private.group_day(s, d) where p_new union all select * from pg_temp.old_group_day(s, d) where not p_new) g), '') || E'\n';
      end loop;
    end loop;
  end loop;
  return v;
end $f$;

select is(pg_temp.answers(true), pg_temp.answers(false), 'prayers apart off: the same answer as before (two spaces, six days, five clock times)');
select ok(pg_temp.answers(true) ~ ',[0-9]+,[0-9]+,[0-9]+,', 'and it holds open days with ticks, not only empty ones');
create temp table off_answers as select pg_temp.answers(true) as a;
update public.space_settings set prayers_apart_from = '2026-12-21' where space_id = pg_temp.u(101);
select is(pg_temp.answers(true), pg_temp.answers(false), 'prayers apart from 21 December: the same answer as before');
select isnt(pg_temp.answers(true), (select a from off_answers), 'and the answers do change with the prayers apart, so both ways were tried');
select ok(position('member_time_zone(p_space' in pg_get_functiondef('private.group_day(uuid,date)'::regprocedure)) = 0, 'no time-zone call per member');
update public.space_settings set use_member_time_zone = false, default_time_zone = 'America/Toronto' where space_id = pg_temp.u(101);
select is(pg_temp.answers(true), pg_temp.answers(false), 'and the same with the space''s own time zone');

select * from finish();
rollback;
