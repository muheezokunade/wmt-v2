-- FIRST-CLOSES (Reviewer, #830 27 Dec 20:26): the body shared by prayers-apart-first-closes.sql (totals, safe to post) and
-- prayers-apart-first-closes.private.sql (also lists each wrong day by member id). It only selects, into temp tables; the
-- two scripts run it in a transaction and roll it back. (The CHANGEOVER pretend run includes it too, before
-- its own rollback, which is how it is tested.)
--
-- Every day closed in WMT from the start date is worked out again here and compared with what the 11pm close stored.
-- The rule is written out in this file, not called: none of private.close_member_day, prayers_apart_judge,
-- prayers_apart_counts, first_prayers_judge, day_status_of or is_excused is used. What it reads is what was there that
-- day: her list for the day (private.tasks_on, the same list the app shows, unchanged by PRAYERS-APART), her ticks
-- (task_days), excused periods, free days, pauses, leave, pardons and undos, whether ticking was blocked at the lock (as
-- the close stored it, since what was overdue then can't be seen afterwards) and whether it was the prayers' first day
-- for her (private.is_first_prayer_day).
--
-- Days before the start date are checked too: any the close changed after the release (audit log 'day.corrected', or
-- corrected_at) are worked out by the old rule, and any prayers row kept for one is counted.
--
-- Excused days are the member's alone (Reviewer, c697): they are worked out as they must be, but no reason, count or line
-- printed here shows one. A wrong day is printed as its id, the day, the stored status and the right one, nothing more.
--
-- psql variables, set by the two scripts: fc_list (1 lists the wrong days), fc_released (when the update went live).

select (set_config('fc.list', :'fc_list', true) || set_config('fc.released', :'fc_released', true)) is null;

create temp table fc_space  as
select ss.space_id, ss.prayers_apart_from as from_day, coalesce(ss.daily_standard_pct, 80) as std,
       coalesce(ss.non_negotiable_miss_is_missed_day, true) as must_rule, coalesce(ss.prayers_compulsory, true) as setting
  from public.spaces sp join public.space_settings ss on ss.space_id = sp.id
 where sp.slug = 'wmt';

do $$ begin
  if not exists (select 1 from fc_space) then raise exception 'FIRST-CLOSES: the WMT Space was not found'; end if;
  if (select from_day from fc_space) is null then raise exception 'FIRST-CLOSES: WMT''s start date is not set'; end if;
end $$;

-- The days to check, with what the close stored.
create temp table fc_days  as
select r.space_id, r.user_id, r.day, r.status::text as got_status, r.tasks_total as got_total, r.tasks_done as got_done,
       r.pct as got_pct, r.must_missed as got_must, r.blocked, r.day >= f.from_day as apart, f.std, f.must_rule, f.setting,
       p.due as got_due, p.done as got_pr_done, p.left_prayers as got_left, p.compulsory as got_compulsory, p.day is not null as has_prayers
  from public.day_results r
  join fc_space f on f.space_id = r.space_id
  left join private.day_prayers p on p.space_id = r.space_id and p.user_id = r.user_id and p.day = r.day
 where r.day >= f.from_day
    or r.corrected_at >= current_setting('fc.released')::timestamptz
    or p.day is not null
    or exists (select 1 from public.audit_log a where a.space_id = r.space_id and a.target_id = r.user_id and a.action = 'day.corrected'
                 and a.details ->> 'day' = r.day::text and a.created_at >= current_setting('fc.released')::timestamptz);

-- What was there that day.
create temp table fc_facts  as
select d.*,
       exists (select 1 from public.free_days x where x.space_id = d.space_id and x.day = d.day) as free,
       exists (select 1 from public.pauses x where x.space_id = d.space_id and x.user_id = d.user_id and x.cancelled_at is null
                 and d.day between x.start_day and x.end_day) as paused,
       exists (select 1 from public.leave_days x where x.space_id = d.space_id and x.user_id = d.user_id and x.day = d.day and x.status = 'booked') as on_leave,
       private.counts_on(d.space_id, d.user_id, d.day) as counts,
       exists (select 1 from public.excused_periods e where e.user_id = d.user_id and e.starts_on <= d.day
                 and d.day < coalesce(e.ended_early_on, e.ends_on)) as excused,
       private.is_first_prayer_day(d.space_id, d.user_id, d.day) as first,
       exists (select 1 from public.pardon_requests q where q.space_id = d.space_id and q.member_id = d.user_id and q.day = d.day and q.status = 'granted')
         or exists (select 1 from public.missed_day_undos u where u.space_id = d.space_id and u.user_id = d.user_id and u.day = d.day) as pardon,
       l.*
  from fc_days d
  cross join lateral (
    select count(*) filter (where not prayer)::int as own_n,                     -- her own actions (other built-ins included)
           count(*) filter (where not prayer and done)::int as own_t,
           coalesce(bool_or(must and not done and not prayer), false) as own_must_left,
           count(*) filter (where prayer)::int as pr_n,                          -- the five prayers
           count(*) filter (where prayer and done)::int as pr_t,
           coalesce(bool_or(must and not done and prayer), false) as pr_must_left,
           coalesce(array_agg(builtin order by ord) filter (where prayer and not done), '{}') as pr_left,
           count(*) filter (where builtin is not null)::int as bi_n,            -- the old first-day rule splits by built-in
           count(*) filter (where builtin is not null and done)::int as bi_t,
           count(*) filter (where builtin is null)::int as un_n,
           count(*) filter (where builtin is null and done)::int as un_t,
           coalesce(bool_or(must and not done and builtin is null), false) as un_must_left
      from (select t.builtin, t.must, coalesce(k.done, false) as done,
                   coalesce(t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha'), false) as prayer,
                   array_position(array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'], t.builtin) as ord
              from private.tasks_on(d.space_id, d.user_id, d.day) t
              left join public.task_days k on k.task_id = t.id and k.day = d.day) x) l;

-- The rule, written out.
create temp table fc_want  as
select f.*, n.*, b.*, j.*, s.*
  from fc_facts f
  cross join lateral (
    -- the new rule's numbers: no prayers are due on excused days; compulsory unless it is her first prayers day
    select case when f.excused then 0 else f.pr_n end as due,
           case when f.excused then 0 else f.pr_t end as due_done,
           f.setting and not f.first as compulsory) n
  cross join lateral (
    select case
             when f.free then 'free' when f.paused then 'paused' when f.on_leave then 'leave' when not f.counts then 'no_tasks'
             when f.apart then
               case when f.blocked then 'missed'
                    when n.compulsory and n.due_done < n.due then 'missed'
                    when f.own_must_left and f.must_rule then 'missed'
                    when f.own_n = 0 then case when n.due > 0 and n.due_done = n.due then 'perfect'
                                               when n.due > 0 and n.due_done > 0 then 'met'
                                               when n.due > 0 then 'no_tasks'
                                               when f.excused then 'perfect' else 'no_tasks' end
                    when f.own_t = f.own_n and (n.due_done = n.due or not n.compulsory) then 'perfect'   -- SOLAH-PERFECT (997597)
                    when f.own_t * 100 >= f.std * f.own_n then 'met'
                    else 'missed' end
             else   -- the old rule: everything on the list in the 80%
               case when f.own_n + f.pr_n = 0 then case when f.blocked then 'missed' else 'no_tasks' end
                    when f.blocked then 'missed'
                    when (f.own_must_left or f.pr_must_left) and f.must_rule then 'missed'
                    when f.own_t + f.pr_t = f.own_n + f.pr_n then 'perfect'
                    when (f.own_t + f.pr_t) * 100 >= f.std * (f.own_n + f.pr_n) then 'met'
                    else 'missed' end
           end as base) b
  cross join lateral (
    -- FIRST-PRAYERS under the old rule: on her first prayers day the better of with and without the built-ins, never
    -- missed for an unticked built-in.
    select case
             when f.apart or b.base not in ('missed', 'met') or f.blocked or f.free or f.paused or f.on_leave or not f.counts
                  or not f.first then b.base
             else (select case
                            when f.un_n = 0 then case when a_s = 'missed' and f.pr_t = 0 then 'no_tasks' else a_s end
                            when array_position(array['missed', 'met', 'perfect'], u_s) > array_position(array['missed', 'met', 'perfect'], a_s) then u_s
                            else a_s end
                     from (select case when f.un_n + f.bi_n = 0 then null when f.un_must_left and f.must_rule then 'missed'
                                       when f.un_t + f.bi_t = f.un_n + f.bi_n then 'perfect'
                                       when (f.un_t + f.bi_t) * 100 >= f.std * (f.un_n + f.bi_n) then 'met' else 'missed' end as a_s,
                                  case when f.un_n = 0 then null when f.un_must_left and f.must_rule then 'missed'
                                       when f.un_t = f.un_n then 'perfect'
                                       when f.un_t * 100 >= f.std * f.un_n then 'met' else 'missed' end as u_s) z)
           end as judged) j
  cross join lateral (
    select case when j.judged = 'missed' and f.pardon then 'pardoned' else j.judged end as want_status,
           case
             when f.free or f.paused or f.on_leave then 'a day off'
             when not f.counts then 'before her first day'
             when not f.apart then 'before the start date (old rule)'
             when j.judged = 'missed' and f.pardon then 'pardoned or undone'
             when f.blocked then 'blocked at the lock'
             when n.compulsory and n.due_done < n.due then 'a prayer left'
             when f.own_must_left and f.must_rule then 'an own MUST left'
             when f.first and not f.excused then 'her first prayers day'
             when f.own_n = 0 then 'no actions of her own'
             when j.judged = 'perfect' then 'everything done'
             when j.judged = 'met' then '80% of her own'
             else 'under 80% of her own' end as reason) s;

-- Right means: the status; for a new-rule day that counts, her own actions as the numbers, the % of her own (100 for a
-- met or perfect day with none), MUST missed for a prayer or own MUST left, and the member's prayers row (due, ticked,
-- which left, compulsory); for an old-rule day or a day off, no prayers row.
create temp table fc_result  as
select w.*,
       w.got_status = w.want_status
       and case
             when not w.apart or w.want_status in ('free', 'paused', 'leave') or not w.counts then not w.has_prayers
             else w.got_total = w.own_n and w.got_done = w.own_t
                  and w.got_pct = case when w.own_n > 0 then floor(w.own_t * 100.0 / w.own_n)::int
                                       when w.judged in ('met', 'perfect') then 100 else 0 end
                  and w.got_must = ((w.compulsory and w.due_done < w.due) or w.own_must_left)
                  and w.has_prayers and w.got_due = w.due and w.got_pr_done = w.due_done
                  and w.got_left = case when w.excused then '{}'::text[] else w.pr_left end
                  and w.got_compulsory = w.compulsory
           end as right_one
  from fc_want w;

select format('FIRST-CLOSES, %s: %s days closed in WMT from %s. Right: %s. Wrong: %s.',
              to_char(now() at time zone 'Africa/Lagos', 'DD Mon HH24:MI "Lagos"'),
              count(*) filter (where apart), (select from_day from fc_space),
              count(*) filter (where apart and right_one), count(*) filter (where apart and not right_one)) as "FIRST-CLOSES"
  from fc_result;
select format('  by day %s: %s right, %s wrong', day, count(*) filter (where right_one), count(*) filter (where not right_one)) as "by day"
  from fc_result where apart group by day order by day;
select format('  %s: %s days, %s right, %s wrong', reason, count(*), count(*) filter (where right_one), count(*) filter (where not right_one)) as "by reason"
  from fc_result where apart group by reason order by reason;
select format('Before %s: %s days changed since the release at %s, %s with a prayers row. By the old rule %s right, %s wrong.',
              (select from_day from fc_space), count(*), current_setting('fc.released'), count(*) filter (where has_prayers),
              count(*) filter (where right_one), count(*) filter (where not right_one)) as "before the start date"
  from fc_result where not apart;
-- Only the private version lists the wrong days: the id, the day, what's stored and what it should be. Nothing else,
-- so neither a count nor a reason can show an excused day. ("stored met, should be met" means a number is wrong.)
select format('  WRONG %s %s: stored %s, should be %s', user_id, day, got_status, want_status) as "wrong days"
  from fc_result where not right_one and current_setting('fc.list') = '1' order by day, user_id;

