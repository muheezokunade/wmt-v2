-- FRIDAY-CLOSE (Reviewer, #830 29 Dec 20:45): the nine questions asked of the copy after the made-up walk to Saturday
-- 07:00. Run by first-close-walk.sh, in one transaction that is rolled back (the readers below are called as members and
-- admins, and nothing they do should stay).
--
-- Each question prints one line to :pub, "CHECK|<n>|yes" or "CHECK|<n>|no", and "none" beside a yes when nobody on the
-- copy was in that case, so a yes is never mistaken for a check of something that wasn't there. No count, name or id
-- goes to :pub. Everything behind a "no" (member ids, days, statuses, error codes) goes to :priv, which the walk
-- encrypts to the Reviewer.
--
-- Days asked about: Thursday 31 December and Friday 1 January, each in the member's own time zone. Members asked about:
-- everyone whose WMT membership is active.
--
-- psql variables: pub, priv (files), walk_to (the walk's last moment), walk_from (its first), walk_eve (when the evening
-- notice went), fc_body (prayers-apart-first-closes-body.sql).
\set ON_ERROR_STOP on
set client_min_messages = warning;
begin;
select set_config('wmt.test_now', :'walk_to', true) is null as clock_set \gset

create temp table w_space as
select s.id as space_id, ss.prayers_apart_from as from_day, coalesce(ss.daily_standard_pct, 80) as std,
       coalesce(ss.non_negotiable_miss_is_missed_day, true) as must_rule
  from public.spaces s join public.space_settings ss on ss.space_id = s.id where s.slug = 'wmt';
create temp table w_days as select d::date as day from generate_series(date '2026-12-31', date '2027-01-01', interval '1 day') d;
create temp table w_members as
select m.space_id, m.user_id, m.role::text as role, m.created_at, private.member_time_zone(m.space_id, m.user_id) as tz
  from public.memberships m join w_space w on w.space_id = m.space_id where m.status = 'active';
create temp table w_results as
select r.*, w.from_day, w.std, w.must_rule, r.day >= w.from_day as apart
  from public.day_results r join w_space w on w.space_id = r.space_id join w_days d on d.day = r.day;

-- What each member's day held apart from the five prayers: whether her own actions alone (or ticking being blocked) make
-- it a missed day. A missed day without that was missed for a prayer.
create temp table w_own as
select r.space_id, r.user_id, r.day, r.status::text as status, r.blocked, r.apart,
       count(*) filter (where not x.prayer)::int as own_n, count(*) filter (where not x.prayer and x.done)::int as own_t,
       coalesce(bool_or(x.must and not x.done and not x.prayer), false) as own_must_left, r.std, r.must_rule
  from w_results r
  left join lateral (
    select t.must, coalesce(k.done, false) as done, coalesce(t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha'), false) as prayer
      from private.tasks_on(r.space_id, r.user_id, r.day) t left join public.task_days k on k.task_id = t.id and k.day = r.day) x on true
 group by r.space_id, r.user_id, r.day, r.status, r.blocked, r.apart, r.std, r.must_rule;
create temp table w_for_a_prayer as
select o.* from w_own o
 where o.status = 'missed' and not o.blocked and not (o.own_must_left and o.must_rule)
   and not (o.own_n > 0 and o.own_t * 100 < o.std * o.own_n);

\o :priv
\qecho '== FRIDAY-CLOSE details (encrypted to the Reviewer) =='

-- 1. Nobody has two results for a day (nor two prayers rows).
create temp table c1 as
select 'day_results' as tbl, space_id, user_id, day from public.day_results r where exists (select 1 from w_space w where w.space_id = r.space_id)
 group by space_id, user_id, day having count(*) > 1
union all
select 'day_prayers', space_id, user_id, day from private.day_prayers p where exists (select 1 from w_space w where w.space_id = p.space_id)
 group by space_id, user_id, day having count(*) > 1;
\qecho '-- 1. two results for one day'
select tbl, user_id, day from c1 order by 2, 3;

-- 2. Everyone active has a result for each day, or a known reason for none: they joined after it (in their own time),
-- or its close (their 11pm) hadn't come by the walk's end. A close that failed is never a reason.
create temp table c2 as
select m.user_id, d.day,
       case when exists (select 1 from w_results r where r.user_id = m.user_id and r.day = d.day) then 'has a result'
            when (m.created_at at time zone m.tz)::date > d.day then 'joined after it'
            when private.lock_at(m.space_id, m.user_id, d.day) > :'walk_to'::timestamptz then 'its close comes after the walk'
            else 'NO RESULT' end as what,
       (select string_agg(q.status::text, ',') from private.day_close_queue q
         where q.space_id = m.space_id and q.user_id = m.user_id and q.day = d.day and q.status::text not in ('done', 'pending')) as queue
  from w_members m cross join w_days d;
\qecho '-- 2. an active member with no result and no known reason, or a close that failed'
select user_id, day, what, queue from c2 where what = 'NO RESULT' or queue is not null order by 1, 2;
\qecho '-- 2. known reasons (counts)'
select what, count(*) from c2 group by 1 order by 1;

-- 3. Nobody paused or on leave is missed, and nobody excused is missed for a prayer.
create temp table c3 as
select o.user_id, o.day, o.status,
       exists (select 1 from public.pauses p where p.space_id = o.space_id and p.user_id = o.user_id and p.cancelled_at is null
                 and o.day between p.start_day and p.end_day) as paused,
       exists (select 1 from public.leave_days l where l.space_id = o.space_id and l.user_id = o.user_id and l.day = o.day
                 and l.status = 'booked') as on_leave,
       private.is_excused(o.user_id, o.day) as excused,
       exists (select 1 from w_for_a_prayer f where f.user_id = o.user_id and f.day = o.day) as for_a_prayer
  from w_own o;
\qecho '-- 3. paused or on leave and missed, or excused and missed for a prayer'
select user_id, day, status, paused, on_leave, excused from c3
 where status = 'missed' and (paused or on_leave or (excused and for_a_prayer)) order by 1, 2;

-- 4. Nobody is missed for a prayer on their first prayers day (their own actions can still make it a missed day).
create temp table c4 as
select o.user_id, o.day, o.status, private.is_first_prayer_day(o.space_id, o.user_id, o.day) as first,
       exists (select 1 from w_for_a_prayer f where f.user_id = o.user_id and f.day = o.day) as for_a_prayer
  from w_own o;
\qecho '-- 4. missed for a prayer on their first prayers day'
select user_id, day, status from c4 where first and for_a_prayer order by 1, 2;

-- 5a. Each result from the start date agrees with private.prayers_apart_judge worked out again now: status (pardoned
-- where a pardon or an undo turned a missed day), her own numbers, MUST missed, and her prayers row.
create temp table c5 as
select r.user_id, r.day, r.status::text as got, j.status as judged,
       case when j.status = 'missed' and (exists (select 1 from public.pardon_requests q where q.space_id = r.space_id and q.member_id = r.user_id
                                                     and q.day = r.day and q.status = 'granted')
                                        or exists (select 1 from public.missed_day_undos u where u.space_id = r.space_id and u.user_id = r.user_id
                                                     and u.day = r.day)) then 'pardoned' else j.status end as want,
       r.tasks_total = j.total and r.tasks_done = j.done and r.pct = j.pct and r.must_missed = j.must_missed as numbers_agree,
       p.day is not null and p.due = j.due and p.done = j.prayers_done and p.left_prayers = j.prayers_left
         and p.compulsory = j.compulsory as prayers_agree
  from w_results r
  cross join lateral private.prayers_apart_judge(r.space_id, r.user_id, r.day, r.blocked) j
  left join private.day_prayers p on p.space_id = r.space_id and p.user_id = r.user_id and p.day = r.day
 where r.apart and r.status::text not in ('free', 'paused', 'leave') and private.counts_on(r.space_id, r.user_id, r.day);
\qecho '-- 5a. a result the judge disagrees with'
select user_id, day, got, want, numbers_agree, prayers_agree from c5
 where got <> want or not numbers_agree or not prayers_agree order by 1, 2;

-- 5b. And with FIRST-CLOSES, which writes the rule out instead of calling the judge (main's read-only check, the one the
-- Reviewer runs on production after 1 January). Its totals go to the encrypted output only: they count members.
\set fc_list 1
\set fc_released :walk_from
\qecho '-- 5b. FIRST-CLOSES (its own lines; WRONG lines are the disagreements)'
\i :fc_body

-- 6. No family, buddy or admin reader names a prayer. Each member reads their family and buddy pages; each admin and
-- the owner read the admin list, missed days, the %s and everyone else's missed-day page from the start date (their own
-- shows them their own prayers). What people wrote themselves may name a prayer (an action called "Two pages after
-- Fajr", a family's name) and isn't the app naming one, so a value that is exactly such words is taken out first. And no notice queued
-- during the walk to anyone but the member whose day it was names a prayer.
create temp table c6 (who uuid, reader text, day date, code text, names_one boolean, at_key text);
create temp table w_words as
select distinct x.word from (
  select title from public.tasks where builtin is null
  union all select first_name from public.profiles
  union all select name from public.buddy_families
  union all select details ->> 'reason' from public.audit_log where details ? 'reason') x(word)
 where x.word ~* '\m(fajr|dhuhr|zuhr|asr|maghrib|isha|jumu.?ah|salah|salat|prayer|prayers)\M'
   and x.word not in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha');   -- the app's own names for them are never taken out
create function pg_temp.read_as(p_user uuid, p_reader text, p_sql text, p_day date default null, p_a uuid default null,
                                p_b uuid[] default null, p_c date[] default null) returns void language plpgsql as $f$
declare
  v_text text;
  v_word text;
  c_names constant text := '\m(fajr|dhuhr|zuhr|asr|maghrib|isha|jumu.?ah|salah|salat|prayer|prayers)\M';
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  begin
    execute 'set local role authenticated';
    execute p_sql into v_text using p_a, p_day, p_b, p_c;
    execute 'reset role';
    if v_text ~* c_names then
      for v_word in select word from w_words loop v_text := replace(v_text, to_json(v_word)::text, '""'); end loop;
    end if;
    insert into c6 values (p_user, p_reader, p_day, null, coalesce(v_text, '') ~* c_names,
      substring(v_text from '(?i)"([a-z_]+)": "[^"]*' || c_names));
  exception when others then
    execute 'reset role';
    insert into c6 values (p_user, p_reader, p_day, sqlstate, false, null);
  end;
end $f$;
select pg_temp.read_as(m.user_id, 'family_space', 'select public.family_space($1)::text', null, m.space_id) from w_members m;
select pg_temp.read_as(m.user_id, 'my_buddy', 'select public.my_buddy($1)::text', null, m.space_id) from w_members m;
select pg_temp.read_as(a.user_id, x.reader, x.sql, null, a.space_id, (select array_agg(user_id) from w_members), (select array_agg(day) from w_days))
  from w_members a
  cross join (values ('missed_days_for_admin', 'select public.missed_days_for_admin($1)::text'),
                     ('admin_members', 'select public.admin_members($1, false)::text'),
                     ('admin_members (all)', 'select public.admin_members($1, true)::text'),
                     ('admin_day_pcts', 'select jsonb_agg(to_jsonb(x))::text from public.admin_day_pcts($1, $3, $4) x')) x(reader, sql)
 where a.role in ('admin', 'owner');
-- Only the days from the start date: before it the prayers were actions like any other, and an admin's page of
-- Thursday lists them as it always has.
create temp table w_missed as select user_id, day from w_results where status::text = 'missed' and apart;
select pg_temp.read_as(a.user_id, 'missed_day_page', format('select public.missed_day_page($1, $2, %L)::text', d.user_id), d.day, a.space_id)
  from w_members a join w_missed d on d.user_id <> a.user_id where a.role in ('admin', 'owner');
-- Notices: a notice queued during the walk may name a prayer only if it is one of the member's own about her own day
-- (the morning list, the last call, the evening and morning notices of the start date, and a newcomer's "Tomorrow counts:
-- ... from Fajr", known by its key and its exact title). Any other that names one (a
-- missed-day notice, a voice note waiting, anything sent about someone else) is a "no", to be read. A list of the kinds
-- that may, not of those that mustn't, so a new kind of notice is asked about rather than let through.
create temp table c6n as
select n.user_id, n.kind, coalesce(n.topic, '-') as topic, n.title,
       (n.title ~* '\m(fajr|dhuhr|zuhr|asr|maghrib|isha|jumu.?ah)\M' or coalesce(n.body, '') ~* '\m(fajr|dhuhr|zuhr|asr|maghrib|isha|jumu.?ah)\M')
       and not (n.kind in ('morning', 'last_call') or (n.kind = 'system' and n.topic is null and n.title ~* '\mprayers\M')
                or (n.kind = 'system' and n.topic is null and n.dedupe_key like 'firstday:%' and n.title = 'Tomorrow counts')) as names_one
  from public.notifications n
  join w_space w on w.space_id = n.space_id
 where not exists (select 1 from walk_guard.notes_before b where b.id = n.id);
\qecho '-- 6. a family, buddy or admin reader, or a notice about someone else, that names a prayer'
select who, reader, day, at_key from c6 where names_one order by 1, 2, 3;
select user_id, kind, topic, title from c6n where names_one order by 1, 2, 4;
\qecho '-- 6. notices the walk queued (kind, topic, title, counts)'
select kind, topic, title, count(*) from c6n group by 1, 2, 3 order by 1, 2, 3;
\qecho '-- 6. readers that refused (code, counts): expected for someone outside a family, or not an admin'
select reader, code, count(*) from c6 where code is not null group by 1, 2 order by 1, 2;
\qecho '-- 6. readers read (counts)'
select reader, count(*) from c6 where code is null group by 1 order by 1;

-- 7. (Reviewer, c883 and 29 Dec 21:55) Thursday's own close, with the date already set, is the old rule's: everything on
-- the list, prayers included, in the one 80%. Asked of everyone active who was a member by Thursday (their time). The
-- rule is written out here, as FIRST-CLOSES writes it for a day before the start date, and none of the app's own judges
-- is called. As there, whether ticking was blocked is taken from the result, since what was overdue then can't be seen
-- afterwards. A day that gives nothing (or has no result) needs a reason from the Reviewer's fixed list; anything else
-- is a "no".
create temp table c7 as
select f.*, z.want, z.numbers_ok, y.reason,
       z.want in ('met', 'perfect') and f.pr_t < f.pr_n and not f.excused and not f.first as rules_differ
  from (
    select m.user_id, r.status::text as got, coalesce(r.blocked, false) as blocked, r.tasks_total, r.tasks_done, r.pct, r.must_missed, w.std, w.must_rule,
           w.from_day,
           exists (select 1 from public.free_days x where x.space_id = m.space_id and x.day = d.day) as free,
           exists (select 1 from public.pauses x where x.space_id = m.space_id and x.user_id = m.user_id and x.cancelled_at is null
                     and d.day between x.start_day and x.end_day) as paused,
           exists (select 1 from public.leave_days x where x.space_id = m.space_id and x.user_id = m.user_id and x.day = d.day and x.status = 'booked') as on_leave,
           private.counts_on(m.space_id, m.user_id, d.day) as counts,
           private.is_excused(m.user_id, d.day) as excused,
           private.is_first_prayer_day(m.space_id, m.user_id, d.day) as first,
           exists (select 1 from public.pardon_requests q where q.space_id = m.space_id and q.member_id = m.user_id and q.day = d.day and q.status = 'granted')
             or exists (select 1 from public.missed_day_undos u where u.space_id = m.space_id and u.user_id = m.user_id and u.day = d.day) as pardon,
           exists (select 1 from private.day_prayers p where p.space_id = m.space_id and p.user_id = m.user_id and p.day = d.day) as prayers_row,
           l.*
      from w_members m
      cross join w_space w
      cross join (select date '2026-12-31' as day) d
      left join public.day_results r on r.space_id = m.space_id and r.user_id = m.user_id and r.day = d.day
      cross join lateral (
        select count(*)::int as all_n, count(*) filter (where done)::int as all_t,
               count(*) filter (where prayer)::int as pr_n, count(*) filter (where prayer and done)::int as pr_t,
               count(*) filter (where not listed)::int as own_n, count(*) filter (where not listed and done)::int as own_t,
               count(*) filter (where listed and done)::int as listed_t,
               coalesce(bool_or(must and not done), false) as must_left, coalesce(bool_or(must and not done and not listed), false) as own_must_left
          from (select t.must, coalesce(k.done, false) as done, t.builtin is not null as listed,
                       coalesce(t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha'), false) as prayer
                  from private.tasks_on(m.space_id, m.user_id, d.day) t left join public.task_days k on k.task_id = t.id and k.day = d.day) x) l
     where (m.created_at at time zone m.tz)::date <= d.day) f
  cross join lateral (
    select case when f.all_n = 0 then null when f.own_must_left and f.must_rule then 'missed' when f.all_t = f.all_n then 'perfect'
                when f.all_t * 100 >= f.std * f.all_n then 'met' else 'missed' end as with_all,
           case when f.own_n = 0 then null when f.own_must_left and f.must_rule then 'missed' when f.own_t = f.own_n then 'perfect'
                when f.own_t * 100 >= f.std * f.own_n then 'met' else 'missed' end as with_own) a
  cross join lateral (
    select case
             when f.free then 'free' when f.paused then 'paused' when f.on_leave then 'leave' when not f.counts then 'no_tasks'
             when f.blocked then 'missed'
             when f.all_n = 0 then 'no_tasks'
             when not f.first then
               case when f.must_left and f.must_rule then 'missed' when f.all_t = f.all_n then 'perfect'
                    when f.all_t * 100 >= f.std * f.all_n then 'met' else 'missed' end
             -- The prayers' first day: the better of with them and without them, never missed for an unticked one.
             when f.all_t = f.all_n then 'perfect'
             when f.own_n = 0 then case when a.with_all = 'missed' and f.listed_t = 0 then 'no_tasks' else a.with_all end
             when 'perfect' in (a.with_all, a.with_own) then 'perfect' when 'met' in (a.with_all, a.with_own) then 'met' else 'missed' end as judged) j
  cross join lateral (
    select case when j.judged = 'missed' and f.pardon then 'pardoned' else j.judged end as want,
           f.free or f.paused or f.on_leave or not f.counts or f.first or f.all_n = 0
             or coalesce(f.tasks_total = f.all_n and f.tasks_done = f.all_t and f.pct = floor(f.all_t * 100.0 / f.all_n)::int
                         and f.must_missed = f.must_left, false) as numbers_ok) z
  cross join lateral (
    select case when f.paused then 'paused' when f.on_leave then 'on leave' when not f.counts then 'free days not started'
                when f.all_n = 0 or (f.first and f.own_n = 0 and f.listed_t = 0) then 'nothing to tick' end as reason) y;
create temp table c7_wrong as
select * from c7
 where from_day is distinct from date '2027-01-01' or got is null and reason is null
    or got is not null and (got <> want or not numbers_ok or prayers_row)
    or got in ('free', 'paused', 'leave', 'no_tasks') and reason is null;
\qecho '-- 7. Thursday: a result that is not the old rule''s, or none and no reason on the list (free = a day off for the whole group)'
select user_id, got, want, reason, numbers_ok, prayers_row, blocked, free from c7_wrong order by 1;
\qecho '-- 7. Thursday by result and reason (counts), and days the two rules would judge differently'
select got, reason, count(*), count(*) filter (where rules_differ) as rules_differ from c7 group by 1, 2 order by 1, 2;

-- 8. (Reviewer, c883 and 29 Dec 21:52) December's goals are there on 1 January. Asked of everyone active with a December
-- goal that wasn't dropped. The one other reason for none is that they planned January themselves and chose none. A
-- goal carried so late that its actions start on Saturday isn't there on the 1st.
create temp table c8 as
select m.user_id, g.*,
       exists (select 1 from private.month_plans x where x.space_id = m.space_id and x.user_id = m.user_id and x.month = '2027-01-01'
                 and x.planned_at is not null) as planned
  from w_members m
  cross join lateral (
    select count(*) filter (where g.month = '2026-12-01')::int as december, count(*) filter (where g.month = '2027-01-01')::int as january,
           count(*) filter (where g.month = '2027-01-01' and (t.n = 0 or t.on_the_1st > 0))::int as january_in_time
      from public.goals g
      cross join lateral (select count(*) as n, count(*) filter (where t.effective_from <= date '2027-01-01') as on_the_1st
                            from public.tasks t where t.goal_id = g.id) t
     where g.space_id = m.space_id and g.owner_id = m.user_id and g.dropped_from is null) g
 where g.december > 0;
\qecho '-- 8. December goals, but none on 1 January and no reason on the list'
select user_id, december, january, january_in_time from c8 where january_in_time = 0 and not planned order by 1;
\qecho '-- 8. fewer goals in January than in December (not a "no": two with one name become one, and a member may drop one)'
select user_id, december, january_in_time from c8 where january_in_time between 1 and december - 1 order by 1;
\qecho '-- 8. in all (counts)'
select case when january_in_time > 0 then 'has January goals' when planned then 'planned January and chose none' else 'NONE' end as what, count(*)
  from c8 group by 1 order by 1;

-- 9. (Reviewer, 29 Dec 21:52) The notices about the prayers' first day, found by key or by title, so a second one under
-- another key is still found. Thursday evening's: once to everyone active, and not to anyone paused over 1 January.
-- Friday's own (the key's date): at most one of "from today", "now" and a newcomer's "start today" each, and none to
-- anyone paused that day. Someone whose pause ends on Thursday gets the evening one, then "from today", never "now".
create temp table c9 as
select m.user_id, m.created_at <= :'walk_eve'::timestamptz as there_that_evening, p.over_friday, p.back_on_friday, n.*,
       -- Whether Friday's sweep had anyone to tell: something to tick, no leave or day off, and a member from before.
       private.prayers_apart_before(m.space_id, m.user_id, m.tz)
         and exists (select 1 from private.tasks_on(m.space_id, m.user_id, date '2027-01-01'))
         and not exists (select 1 from public.leave_days x where x.space_id = m.space_id and x.user_id = m.user_id and x.day = '2027-01-01' and x.status = 'booked')
         and not exists (select 1 from public.free_days x where x.space_id = m.space_id and x.day = '2027-01-01') as friday_due
  from w_members m
  cross join lateral (
    select exists (select 1 from public.pauses x where x.space_id = m.space_id and x.user_id = m.user_id and x.cancelled_at is null
                     and date '2027-01-01' between x.start_day and x.end_day) as over_friday,
           exists (select 1 from public.pauses x where x.space_id = m.space_id and x.user_id = m.user_id and x.cancelled_at is null
                     and x.end_day = '2026-12-31')
             and not exists (select 1 from public.pauses x where x.space_id = m.space_id and x.user_id = m.user_id and x.cancelled_at is null
                     and date '2027-01-01' between x.start_day and x.end_day) as back_on_friday) p
  cross join lateral (
    select count(*) filter (where a.eve)::int as evening,
           count(*) filter (where a.morning and a.for_day = '2027-01-01')::int as friday,
           count(*) filter (where a.morning and a.for_day = '2027-01-01' and a.title = 'Your five prayers stand on their own from today')::int as from_today,
           count(*) filter (where a.title = 'Your five prayers stand on their own now')::int as said_now
      from (select x.title, x.dedupe_key like 'prayers-apart-eve:%' or x.title = 'From tomorrow, your five prayers stand on their own' as eve,
                   x.dedupe_key like 'prayers-apart-day:%' or x.dedupe_key like 'prayers-first:%'
                     or x.title in ('Your five prayers stand on their own from today', 'Your five prayers stand on their own now',
                                    'Your five daily prayers start today') as morning,
                   substring(x.dedupe_key from '\d{4}-\d\d-\d\d')::date as for_day
              from public.notifications x where x.space_id = m.space_id and x.user_id = m.user_id) a) n;
create temp table c9_wrong as
select * from c9
 where evening > 1 or friday > 1 or (over_friday and (evening > 0 or friday > 0))
    or (there_that_evening and not over_friday and evening = 0)
    or (back_on_friday and (said_now > 0 or (friday_due and from_today = 0)));
\qecho '-- 9. a notice about the prayers'' first day twice, to someone paused, or missing'
select user_id, over_friday, back_on_friday, friday_due, evening, friday, from_today, said_now from c9_wrong order by 1;
\qecho '-- 9. who was told (counts)'
select over_friday, back_on_friday, evening, friday, count(*) from c9 group by 1, 2, 3, 4 order by 1, 2, 3, 4;
\o

\pset format unaligned
\pset tuples_only on
\o :pub
select 'CHECK|1|' || case when exists (select 1 from c1) then 'no' else 'yes' end;
select 'CHECK|2|' || case when exists (select 1 from c2 where what = 'NO RESULT' or queue is not null) then 'no'
                          when not exists (select 1 from c2) then 'yes|none' else 'yes' end;
select 'CHECK|3|' || case when exists (select 1 from c3 where status = 'missed' and (paused or on_leave or (excused and for_a_prayer))) then 'no'
                          when not exists (select 1 from c3 where paused or on_leave or excused) then 'yes|none' else 'yes' end;
select 'CHECK|4|' || case when exists (select 1 from c4 where first and for_a_prayer) then 'no'
                          when not exists (select 1 from c4 where first) then 'yes|none' else 'yes' end;
select 'CHECK|5|' || case when exists (select 1 from c5 where got <> want or not numbers_agree or not prayers_agree)
                            or exists (select 1 from fc_result where not right_one) then 'no'
                          when not exists (select 1 from c5) then 'yes|none' else 'yes' end;
select 'CHECK|6|' || case when exists (select 1 from c6 where names_one) or exists (select 1 from c6n where names_one) then 'no'
                          when not exists (select 1 from c6 where code is null) then 'yes|none' else 'yes' end;
-- Whether the made-up days reached Friday's close unblocked: a perfect one, a met one with one prayer left, a missed one
-- with every prayer done, and one with none. If not, the answers above were hardly tested, and the walk is red.
select 'COVER|' || case when bool_or(r.status::text = 'perfect' and p.done = p.due) and bool_or(r.status::text in ('met', 'perfect', 'missed') and p.done = p.due - 1)
                          and bool_or(r.status::text = 'missed' and p.done = p.due) and bool_or(p.done = 0 and p.due > 0) then 'yes' else 'no' end
  from w_results r join private.day_prayers p on p.space_id = r.space_id and p.user_id = r.user_id and p.day = r.day where r.apart and not r.blocked;
select 'CHECK|7|' || case when exists (select 1 from c7_wrong) or not exists (select 1 from c7) then 'no'
                          when not exists (select 1 from c7 where rules_differ) then 'yes|none' else 'yes' end;
select 'CHECK|8|' || case when exists (select 1 from c8 where january_in_time = 0 and not planned) then 'no'
                          when not exists (select 1 from c8) then 'yes|none' else 'yes' end;
select 'CHECK|9|' || case when exists (select 1 from c9_wrong) then 'no'
                          when not exists (select 1 from c9 where over_friday or back_on_friday) then 'yes|none' else 'yes' end;
\o
rollback;
