-- FRIDAY-CLOSE (Reviewer, #830 29 Dec 20:45): the six questions asked of the copy after the made-up walk to Saturday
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
-- psql variables: pub, priv (files), walk_to (the walk's last moment), walk_from (its first), fc_dir (the folder holding
-- prayers-apart-first-closes-body.sql).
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
-- the owner read the admin list, missed days, the %s and every missed-day page from the start date. And no notice queued
-- during the walk to anyone but the member whose day it was names a prayer.
create temp table c6 (who uuid, reader text, day date, code text, names_one boolean);
create function pg_temp.read_as(p_user uuid, p_reader text, p_sql text, p_day date default null, p_a uuid default null,
                                p_b uuid[] default null, p_c date[] default null) returns void language plpgsql as $f$
declare v_text text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  begin
    execute 'set local role authenticated';
    execute p_sql into v_text using p_a, p_day, p_b, p_c;
    execute 'reset role';
    insert into c6 values (p_user, p_reader, p_day, null,
      coalesce(v_text, '') ~* '\m(fajr|dhuhr|zuhr|asr|maghrib|isha|jumu.?ah|salah|salat|prayer|prayers)\M');
  exception when others then
    execute 'reset role';
    insert into c6 values (p_user, p_reader, p_day, sqlstate, false);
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
  from w_members a cross join w_missed d where a.role in ('admin', 'owner');
-- Notices: a notice queued during the walk may name a prayer only if it is one of the member's own about her own day
-- (the morning list, the last call, the evening and morning notices of the start date). Any other that names one (a
-- missed-day notice, a voice note waiting, anything sent about someone else) is a "no", to be read. A list of the kinds
-- that may, not of those that mustn't, so a new kind of notice is asked about rather than let through.
create temp table c6n as
select n.user_id, n.kind, coalesce(n.topic, '-') as topic,
       (n.title ~* '\m(fajr|dhuhr|zuhr|asr|maghrib|isha|jumu.?ah)\M' or coalesce(n.body, '') ~* '\m(fajr|dhuhr|zuhr|asr|maghrib|isha|jumu.?ah)\M')
       and not (n.kind in ('morning', 'last_call') or (n.kind = 'system' and n.topic is null and n.title ~* '\mprayers\M')) as names_one
  from public.notifications n
  join w_space w on w.space_id = n.space_id
 where not exists (select 1 from walk_guard.notes_before b where b.id = n.id);
\qecho '-- 6. a family, buddy or admin reader, or a notice about someone else, that names a prayer'
select who, reader, day from c6 where names_one order by 1, 2, 3;
select user_id, kind, topic from c6n where names_one order by 1, 2;
\qecho '-- 6. notices the walk queued (kind, topic, counts)'
select kind, topic, count(*) from c6n group by 1, 2 order by 1, 2;
\qecho '-- 6. readers that refused (code, counts): expected for someone outside a family, or not an admin'
select reader, code, count(*) from c6 where code is not null group by 1, 2 order by 1, 2;
\qecho '-- 6. readers read (counts)'
select reader, count(*) from c6 where code is null group by 1 order by 1;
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
\o
rollback;
