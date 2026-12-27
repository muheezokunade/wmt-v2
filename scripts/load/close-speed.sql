-- CLOSE-SPEED (Reviewer, #830 27 Dec, c687 job 4): the 11pm close under PRAYERS-APART against today's, at :n members.
-- Run it with scripts/load/close-speed.sh on a THROWAWAY local Postgres only; it refuses a database that holds WMT's
-- members. Everything is made up (cs-*@example.test) and rolled back.
--
-- One Space with WMT's rules (Africa/Lagos, closing at 23:00, 80%, built-in prayers, the voice note, the buddy note, the
-- donation, a blocked day missed), families of 10 in buddy pairs. Each member has three daily actions of their own and the
-- five prayers. Wednesday 10 March 2027, ticked as a real evening might be:
--   50% everything; 20% their three and four prayers; 15% two of theirs and all five; 10% one and two prayers; 5% nothing.
-- With :apart = 1 the prayers stand apart from 10 March (that day is the start date's own, as 1 January will be);
-- with 0 no date is set, today's rule. Then private.close_due_days, as pg_cron calls it once a minute, until nothing is left.
-- psql variables: n (members), apart (0 or 1).
\set ON_ERROR_STOP on
\pset pager off
\pset footer off

do $$ begin
  if exists (select 1 from public.memberships m join public.spaces s on s.id = m.space_id where s.slug = 'wmt' and m.status = 'active') then
    raise exception 'This database has WMT''s members in it. The close-speed test runs only on a throwaway local database.';
  end if;
end $$;

begin;
select set_config('cs.n', :'n', true) is null;
select set_config('cs.apart', :'apart', true) is null;
select set_config('wmt.test_now', '2027-03-01 08:00+00', true) is null;

insert into public.spaces (id, slug, name) values ('c5c50000-0000-4000-8000-000000000001', 'close-speed', 'Close speed');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone, lock_time, daily_standard_pct, salah_built_in,
                                   miss_reflection_note, miss_buddy_note, miss_pledge_kobo, blocked_day_is_missed)
values ('c5c50000-0000-4000-8000-000000000001', 'Africa/Lagos', true, '23:00', 80, true, true, true, 500000, true);

create temporary table cs_people as
select n, ('c5c50000-0000-4000-8001-' || lpad(n::text, 12, '0'))::uuid as id from generate_series(1, current_setting('cs.n')::int) n;

insert into auth.users (id, email) select id, 'cs-' || n || '@example.test' from cs_people;
update public.profiles p set first_name = 'Member', gender = 'brother', time_zone = 'Africa/Lagos' from cs_people c where p.id = c.id;
insert into public.memberships (space_id, user_id, role, status, created_at)
select 'c5c50000-0000-4000-8000-000000000001', id, (case when n = 1 then 'owner' else 'member' end)::public.space_role, 'active', '2027-03-01 04:00+00'
  from cs_people;
insert into public.buddy_families (id, space_id, name)
select ('c5c50000-0000-4000-8002-' || lpad(f::text, 12, '0'))::uuid, 'c5c50000-0000-4000-8000-000000000001', 'Family ' || f
  from generate_series(1, (current_setting('cs.n')::int + 9) / 10) f;
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select 'c5c50000-0000-4000-8000-000000000001', ('c5c50000-0000-4000-8002-' || lpad((((n - 1) / 10) + 1)::text, 12, '0'))::uuid, id, '2027-02-01'
  from cs_people;
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
select 'c5c50000-0000-4000-8000-000000000001', ('c5c50000-0000-4000-8002-' || lpad((((a.n - 1) / 10) + 1)::text, 12, '0'))::uuid, a.id, b.id, 'buddy', '2027-02-01'
  from cs_people a join cs_people b on b.n = a.n + 1 where a.n % 2 = 1;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('c5c50000-0000-4000-8003-' || lpad(n::text, 12, '0'))::uuid, 'c5c50000-0000-4000-8000-000000000001', id, '2027-03-01', 'faith', 'Goal', 90, 'days'
  from cs_people;
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from)
select 'c5c50000-0000-4000-8000-000000000001', c.id, ('c5c50000-0000-4000-8003-' || lpad(c.n::text, 12, '0'))::uuid, 'Action ' || a, '2027-03-01'
  from cs_people c, generate_series(1, 3) a;
update public.tasks set effective_from = '2027-03-01' where space_id = 'c5c50000-0000-4000-8000-000000000001' and builtin is not null;

-- A steady week behind it: 1 to 9 March, everything ticked and the days already closed perfect (written directly, not
-- timed, as a week of 11pm closes would have left them), so only the 10th is left.
set local session_replication_role = replica;
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select t.space_id, t.id, t.owner_id, d::date, true, d + interval '12 hours', gen_random_uuid()
  from public.tasks t, generate_series('2027-03-01'::timestamptz, '2027-03-09', interval '1 day') d
 where t.space_id = 'c5c50000-0000-4000-8000-000000000001';
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
select 'c5c50000-0000-4000-8000-000000000001', c.id, d::date, 'perfect', 8, 8, 100, false, false
  from cs_people c, generate_series('2027-03-01'::date, '2027-03-09', interval '1 day') d;
set local session_replication_role = origin;
-- The evening's ticks: k own actions and p prayers (in order), by member.
select set_config('wmt.test_now', '2027-03-10 18:00+00', true) is null;
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select t.space_id, t.id, t.owner_id, '2027-03-10', true, '2027-03-10 18:00+00', gen_random_uuid()
  from (select t.*, c.n, row_number() over (partition by t.owner_id, t.builtin is null
                                            order by array_position(array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'], t.builtin), t.title) as k
          from public.tasks t join cs_people c on c.id = t.owner_id
         where t.space_id = 'c5c50000-0000-4000-8000-000000000001') t
  cross join lateral (select case when t.n % 20 < 10 then 3 when t.n % 20 < 14 then 3 when t.n % 20 < 17 then 2 when t.n % 20 < 19 then 1 else 0 end as own,
                             case when t.n % 20 < 10 then 5 when t.n % 20 < 14 then 4 when t.n % 20 < 17 then 5 when t.n % 20 < 19 then 2 else 0 end as pr) m
 where (t.builtin is null and t.k <= m.own) or (t.builtin is not null and t.k <= m.pr);

do $$ begin
  if current_setting('cs.apart') = '1' then
    update public.space_settings set prayers_apart_from = '2027-03-10' where space_id = 'c5c50000-0000-4000-8000-000000000001';
  end if;
end $$;
analyze public.tasks; analyze public.task_days; analyze public.memberships; analyze public.buddy_pairs;

-- The close, as pg_cron calls it, one minute after the lock, until nothing is left.
create temporary table cs_calls (k int, ms numeric, days int);
do $$
declare t0 timestamptz; v_days int; k int := 0;
begin
  perform set_config('wmt.test_now', '2027-03-10 22:01+00', true);
  loop
    k := k + 1;
    t0 := clock_timestamp();
    v_days := coalesce(private.close_due_days(), 0);
    insert into cs_calls values (k, extract(epoch from clock_timestamp() - t0) * 1000, v_days);
    exit when v_days = 0 or k >= 100;
  end loop;
end $$;

select format('CLOSE-SPEED|%s|%s|%s|%s|%s|%s|%s',
              current_setting('cs.n'), case when current_setting('cs.apart') = '1' then 'prayers apart' else 'today''s rule' end,
              count(*) filter (where days > 0), sum(days), round(sum(ms) filter (where days > 0)), round(max(ms)), round(sum(ms) filter (where days > 0) / nullif(sum(days), 0), 2))
  from cs_calls;
select format('RESULTS|%s|%s', status, count(*)) from public.day_results where space_id = 'c5c50000-0000-4000-8000-000000000001' and day = '2027-03-10' group by status order by status;
select format('ITEMS|%s', count(*)) from public.miss_items where space_id = 'c5c50000-0000-4000-8000-000000000001' and day = '2027-03-10';
select format('EARLIER|%s', count(*)) from public.day_results where space_id = 'c5c50000-0000-4000-8000-000000000001' and day < '2027-03-10';
rollback;
