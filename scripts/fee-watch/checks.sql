-- FEE-WATCH (Reviewer, #830 28 Dec 14:45): the checks, as one function in pg_temp. Read by fee-watch.sql (counts only, for a
-- public log) and fee-watch.private.sql (the names behind a count that isn't 0). Each kind is one rule, worked out here from
-- the rules in force, never from the function that applies it, and compared with what the database holds:
--   * PAUSE-FEE (20270222996000) where private.pause_fee_rule_from exists; SAME-DATE (20270222996500) where
--     private.same_date_period exists, for payments from the moment it went live (p_same_from).
-- pg_temp.fee_watch(p_now, p_from, p_same_from) returns one row per finding: (kind, member, detail). p_from: the watch's first
-- day (1 January); nothing older is looked at. It reads only; the caller runs it in a read-only transaction.
create or replace function pg_temp.fee_watch(p_now timestamptz, p_from timestamptz, p_same_from timestamptz default null)
returns table (kind text, space_id uuid, user_id uuid, detail text)
language plpgsql
stable
as $$
declare
  v_pause_from date;
  v_same boolean := to_regproc('private.same_date_period') is not null;
begin
  if to_regproc('private.pause_fee_rule_from') is not null then execute 'select private.pause_fee_rule_from()' into v_pause_from; end if;
  return query
  with members as (
    select m.space_id, m.user_id from public.memberships m join public.spaces s on s.id = m.space_id
     where m.status = 'active' and m.role = 'member' and s.status = 'active'
  ), subs as (
    select x.* from members mm
    cross join lateral (select * from public.subscriptions s where s.space_id = mm.space_id and s.user_id = mm.user_id
                          and s.status not in ('cancelled', 'ended') order by s.created_at desc limit 1) x
  ), fee_notes as (   -- the fee's own notices: Membership's link, or ticking paused for the fee
    select n.* from public.notifications n
     where n.send_after >= p_from and n.send_after <= p_now
       and (n.url like '/you/membership%' or (n.title like 'Ticking is%' and n.body like '%Membership%'))
  ), paid as (   -- successful membership payments in the window, with the period each gave
    select p.id, p.space_id, p.user_id, p.paid_at, p.plan_id, i.period_start, i.period_end, i.subscription_id,
           coalesce((select interval_months from public.member_plans pl where pl.id = p.plan_id), 1) as months
      from public.payments p left join public.invoices i on i.id = p.invoice_id
     where p.kind = 'membership' and p.status = 'success' and p.paid_at >= p_from and p.paid_at <= p_now
       and not exists (select 1 from public.audit_log a where a.target_id = p.id and a.action = 'payment.duplicate')
  )
  -- 1. Ticking paused by the fee, but they've paid for now.
  select 'paid but blocked', s.space_id, s.user_id, 'status ' || s.status || ', paid to ' || s.current_period_end
    from subs s
   where exists (select 1 from private.overdue_items(s.space_id, s.user_id, p_now) o where o.id = s.id)
     and exists (select 1 from paid q where q.user_id = s.user_id and q.space_id = s.space_id and q.period_start <= p_now and q.period_end > p_now)
  union all
  -- 2. Past the last moment to pay, unpaid, and still not paused (the hourly job missed them).
  select 'should be blocked', s.space_id, s.user_id, 'last moment ' || s.grace_ends_at
    from subs s
   where s.status = 'past_due' and s.grace_ends_at < p_now - interval '70 minutes'
     and not private.pays_no_fee(s.space_id, s.user_id)
  union all
  -- 3. Someone who pays no fee, billed or told to pay.
  select 'no fee but billed', mm.space_id, mm.user_id, coalesce('status ' || s.status, 'a fee notice')
    from members mm left join subs s on s.space_id = mm.space_id and s.user_id = mm.user_id
   where private.pays_no_fee(mm.space_id, mm.user_id)
     and (s.status in ('past_due', 'blocked')
          or exists (select 1 from fee_notes n where n.space_id = mm.space_id and n.user_id = mm.user_id
                        and n.send_after > coalesce((select f.since from private.fee_free f where f.space_id = mm.space_id and f.user_id = mm.user_id), '-infinity'))
          or exists (select 1 from private.overdue_items(mm.space_id, mm.user_id, p_now) o where o.note = 'membership fee'))
  union all
  -- 4. Free days over, but still free.
  select 'free days not ended', s.space_id, s.user_id, 'ended ' || s.trial_ends_at
    from subs s where s.status = 'trialing' and s.trial_ends_at < p_now - interval '70 minutes'
  union all
  -- 5. Due, and nobody has asked for it (by card or by link) for over an hour.
  select 'due but not asked for', s.space_id, s.user_id, 'due ' || s.next_charge_at
    from subs s
   where s.status = 'active' and not s.cancel_at_period_end and s.next_charge_at < p_now - interval '70 minutes'
     and not private.pays_no_fee(s.space_id, s.user_id)
     and not exists (select 1 from public.payments x where x.space_id = s.space_id and x.user_id = s.user_id and x.kind = 'membership'
                        and x.status = 'pending' and x.created_at > p_now - interval '1 day')
  union all
  -- 6. Given less time to pay than the rule: 11pm on the 5th day after it fell due.
  select 'too little time to pay', s.space_id, s.user_id, 'until ' || s.grace_ends_at || ', due ' || s.unpaid_since
    from subs s
   where s.status in ('past_due', 'blocked') and s.unpaid_since is not null
     and s.grace_ends_at < private.lock_at(s.space_id, s.user_id, (s.unpaid_since at time zone private.member_time_zone(s.space_id, s.user_id))::date + 5)
  union all
  -- 7. PAUSE-FEE: a pause made on or after its start date moved a fee date (free days and days away still move it).
  select 'a new pause moved the date', z.space_id, z.user_id, 'pause ' || z.start_day || ' to ' || z.end_day
    from public.audit_log a join public.pauses z on z.id = (a.details ->> 'pause')::uuid
   where v_pause_from is not null and a.action = 'subscription.paused_fee_moved' and a.created_at >= p_from
     and (z.created_at at time zone 'Africa/Lagos')::date >= v_pause_from
     and not exists (select 1 from public.subscriptions s where s.id = a.target_id and s.trial_ends_at is not null)
     and not exists (select 1 from public.member_deactivations d where d.space_id = z.space_id and d.user_id = z.user_id
                        and d.reactivated_at is not null and z.start_day >= d.from_day and z.end_day <= coalesce(d.until_day, z.end_day))
  union all
  -- 8. Notices that should have gone and didn't.
  --    a. Fell due (by link, a refused card, or the end of free days) over two hours ago: told.
  select 'not told it was due', s.space_id, s.user_id, 'due ' || s.unpaid_since
    from subs s
   where s.status in ('past_due', 'blocked') and s.unpaid_since >= p_from and s.unpaid_since < p_now - interval '2 hours'
     and s.refunded_kobo is null
     and not exists (select 1 from public.notifications n where n.space_id = s.space_id and n.user_id = s.user_id
                        and (n.dedupe_key like 'renew-link:' || s.id || ':%' or n.dedupe_key like 'renewal-failed:' || s.id || ':%'
                             or n.dedupe_key = 'trial-ended:' || s.id))
  union all
  --    b. Their last day to pay, from 10am: "Last day to pay".
  select 'not told the last day', s.space_id, s.user_id, 'last day ' || (s.grace_ends_at at time zone 'Africa/Lagos')::date
    from subs s
   where s.status in ('past_due', 'blocked') and s.refunded_kobo is null and s.grace_ends_at >= p_from
     and p_now >= ((s.grace_ends_at at time zone private.member_time_zone(s.space_id, s.user_id))::date + time '10:00')
                    at time zone private.member_time_zone(s.space_id, s.user_id)
     and not exists (select 1 from public.notifications n where n.space_id = s.space_id and n.user_id = s.user_id
                        and n.dedupe_key = 'grace-last:' || s.id || ':' || s.grace_ends_at::date)
  union all
  --    c. Paused by the fee since before 9am today: told "Ticking is paused".
  select 'not told ticking paused', s.space_id, s.user_id, 'since ' || s.grace_ends_at
    from subs s
   where s.status in ('past_due', 'blocked') and s.grace_ends_at >= p_from
     and p_now >= ((s.grace_ends_at at time zone private.member_time_zone(s.space_id, s.user_id))::date + 1 + time '09:00')
                    at time zone private.member_time_zone(s.space_id, s.user_id)
     and not private.paused_by_more_than_fee(s.space_id, s.user_id)
     and not exists (select 1 from public.notifications n where n.space_id = s.space_id and n.user_id = s.user_id
                        and n.title like 'Ticking is%' and n.send_after >= s.grace_ends_at)
  union all
  -- 9. The same fee notice twice on one day ("still paused" may come morning and evening).
  select 'told twice', n.space_id, n.user_id, n.title || ' x' || count(*) || ' on ' || (n.send_after at time zone 'Africa/Lagos')::date
    from fee_notes n
   group by n.space_id, n.user_id, n.title, (n.send_after at time zone 'Africa/Lagos')::date
  having count(*) > case when n.title = 'Ticking is still paused' then 2 else 1 end
  union all
  -- 10. Told to pay after paying for that time.
  select 'told after paying', n.space_id, n.user_id, n.title || ' at ' || n.send_after
    from fee_notes n
   where (n.title in ('Your membership is due today', 'Last day to pay', 'Ticking is paused', 'Ticking is still paused', 'Your 10 days have ended')
          or n.title like 'This month%didn''t go through')
     and exists (select 1 from paid q where q.space_id = n.space_id and q.user_id = n.user_id
                    and q.paid_at < n.send_after and q.period_end > n.send_after + interval '1 day')
  union all
  -- 11. Each payment in the window gave one period of its plan's length, once.
  select 'payment gave no period', q.space_id, q.user_id, 'paid ' || q.paid_at
    from paid q where q.period_start is null or q.period_end is null
  union all
  select 'payment gave the wrong length', q.space_id, q.user_id, q.period_start || ' to ' || q.period_end
    from paid q
   where q.period_start is not null and q.period_end is not null
     and (extract(year from q.period_end at time zone 'Africa/Lagos') - extract(year from q.period_start at time zone 'Africa/Lagos')) * 12
         + extract(month from q.period_end at time zone 'Africa/Lagos') - extract(month from q.period_start at time zone 'Africa/Lagos') <> q.months
  union all
  select 'two payments for one period', a.space_id, a.user_id, a.period_start || ' and ' || b.period_start
    from paid a join paid b on b.space_id = a.space_id and b.user_id = a.user_id and b.id > a.id
   where a.period_start < b.period_end and b.period_start < a.period_end
  union all
  -- 12. SAME-DATE: a renewal paid less than a whole month late keeps its date; its month doesn't start on the day they pay.
  --     The date it fell due: their last paid invoice's end, or, for those with no invoice (everyone who came from the old app),
  --     the day the database recorded it falling due, in its "due today" or "didn't go through" notice (kept 30 days).
  --     Cut off at the start of that day a month on, so a payment on the edge's own day is never called late.
  select case when d.due is null then 'late payment, date not known' else 'late payment moved the date' end, q.space_id, q.user_id,
         'paid ' || q.paid_at || coalesce(', due ' || d.due, '')
    from paid q
    cross join lateral (
      select max(x) as due from (
        select i.period_end as x from public.invoices i join public.payments y on y.invoice_id = i.id
         where y.space_id = q.space_id and y.user_id = q.user_id and y.status = 'success' and y.id <> q.id and i.period_end <= q.paid_at
        union all
        select (split_part(n.dedupe_key, ':', 3)::date)::timestamp at time zone 'Africa/Lagos' from public.notifications n
         where n.space_id = q.space_id and n.user_id = q.user_id and n.dedupe_key ~ '^(renew-link|renewal-failed):[0-9a-f-]{36}:\d{4}-\d{2}-\d{2}$'
           and split_part(n.dedupe_key, ':', 2) = coalesce(q.subscription_id::text, split_part(n.dedupe_key, ':', 2))
           and n.send_after <= q.paid_at) z) d
   where v_same and q.paid_at >= coalesce(p_same_from, '-infinity')
     and abs(extract(epoch from q.period_start - q.paid_at)) < 300   -- the month started on the day they paid
     -- a first month (after free days, or a first payment) is meant to: told the free days ended, or never due before
     and not exists (select 1 from public.notifications n where n.space_id = q.space_id and n.user_id = q.user_id
                        and (n.dedupe_key like 'trial-ended:%' or n.dedupe_key like 'trial-pay:%'))
     and (d.due is null or q.paid_at < ((d.due at time zone 'Africa/Lagos')::date + interval '1 month')::timestamp at time zone 'Africa/Lagos')
     and (d.due is not null or exists (select 1 from public.subscriptions s where s.id = q.subscription_id and s.created_at < q.paid_at - interval '1 day'))
  union all
  -- 13. A month that started in the window with nothing behind it: no payment, no owner's mark (both make an invoice), and
  --     nothing recorded on the membership (a pause, days away, a refund).
  select 'period with nothing behind it', s.space_id, s.user_id, 'from ' || s.current_period_start
    from subs s
   where s.status = 'active' and s.current_period_start >= p_from and s.current_period_start <= p_now
     and not exists (select 1 from public.invoices i where i.subscription_id = s.id and i.status = 'paid' and i.period_start = s.current_period_start)
     and not exists (select 1 from public.audit_log a where a.target_id = s.id and a.created_at >= p_from)
  union all
  -- 14. What Today would say about ticking, against the membership: paused by the fee exactly when it's unpaid past the
  --     last moment.
  select 'ticking and fee disagree', s.space_id, s.user_id, 'status ' || s.status || ', last moment ' || coalesce(s.grace_ends_at::text, '-')
    from subs s
   where exists (select 1 from private.overdue_items(s.space_id, s.user_id, p_now) o where o.id = s.id)
         <> (s.status in ('past_due', 'blocked') and s.grace_ends_at is not null and s.grace_ends_at < p_now)
  union all
  -- 15. A paying member who should have a membership and has none at all. It starts with their first live tick (a practice
  --     one too), never with a day closing: a newcomer who hasn't ticked yet has none, and that's right, whatever their days
  --     say (the group's free day on 30 December closed as free for people still before their Day 1).
  select 'no membership at all', mm.space_id, mm.user_id, 'ticks, or a membership before, and none now'
    from members mm
   where not private.pays_no_fee(mm.space_id, mm.user_id)
     and not exists (select 1 from public.subscriptions s where s.space_id = mm.space_id and s.user_id = mm.user_id and s.status not in ('cancelled', 'ended'))
     and (exists (select 1 from public.day_results r where r.space_id = mm.space_id and r.user_id = mm.user_id and r.status in ('met', 'perfect'))
          or exists (select 1 from public.task_days t where t.space_id = mm.space_id and t.owner_id = mm.user_id and t.done
                        and t.day >= (t.ticked_at at time zone private.member_time_zone(mm.space_id, mm.user_id))::date - 1)
          -- Moved from the old app, or had one before: any day that counted.
          or ((exists (select 1 from migration.id_map i where i.old_table = 'users' and i.new_id = mm.user_id)
               or exists (select 1 from public.subscriptions s where s.space_id = mm.space_id and s.user_id = mm.user_id))
              and exists (select 1 from public.day_results r where r.space_id = mm.space_id and r.user_id = mm.user_id
                             and r.status not in ('no_tasks', 'free', 'paused'))))
  union all
  -- 16. Active, its month over, and nothing due: no next date, or one after the month ended (unless an owner gave more time).
  select 'month over, nothing due', s.space_id, s.user_id, 'ended ' || s.current_period_end || ', next ' || coalesce(s.next_charge_at::text, 'none')
    from subs s
   where s.status = 'active' and not s.cancel_at_period_end and s.current_period_end < p_now - interval '70 minutes'
     and (s.next_charge_at is null or s.next_charge_at > s.current_period_end)
     and not private.pays_no_fee(s.space_id, s.user_id)
     and not exists (select 1 from public.extension_requests e where e.subscription_id = s.id and e.status = 'approved' and e.new_due_at >= p_now);
end $$;

-- Every kind, so a count of 0 is printed too.
create or replace function pg_temp.fee_watch_members() returns bigint language sql stable as $$
  select count(*) from public.memberships m join public.spaces s on s.id = m.space_id where m.status = 'active' and m.role = 'member' and s.status = 'active' $$;
create or replace function pg_temp.fee_watch_kinds() returns setof text language sql immutable as $$
  select unnest(array['paid but blocked', 'should be blocked', 'no fee but billed', 'free days not ended', 'due but not asked for',
    'too little time to pay', 'a new pause moved the date', 'not told it was due', 'not told the last day', 'not told ticking paused',
    'told twice', 'told after paying', 'payment gave no period', 'payment gave the wrong length', 'two payments for one period',
    'late payment moved the date', 'late payment, date not known', 'period with nothing behind it', 'ticking and fee disagree',
    'no membership at all', 'month over, nothing due']) $$;

-- What it looked at: members, paying, fee-free, no membership yet, in free days, paid, past due, blocked, payments since the first day. These
-- would show the group's income, so only fee-watch.private.sql prints them; the public file says how many members.
create or replace function pg_temp.fee_watch_looked(p_now timestamptz, p_from timestamptz) returns text language sql stable as $$
  with members as (
    select m.space_id, m.user_id, private.pays_no_fee(m.space_id, m.user_id) as free from public.memberships m join public.spaces s on s.id = m.space_id
     where m.status = 'active' and m.role = 'member' and s.status = 'active'
  ), subs as (
    select x.status from members mm
    cross join lateral (select * from public.subscriptions s where s.space_id = mm.space_id and s.user_id = mm.user_id
                          and s.status not in ('cancelled', 'ended') order by s.created_at desc limit 1) x
  )
  select 'looked at: ' || (select count(*) from members) || ' members (' || (select count(*) filter (where not free) from members) || ' paying, '
      || (select count(*) filter (where free) from members) || ' fee-free); '
      || (select count(*) from members mm where not mm.free and not exists (select 1 from public.subscriptions s where s.space_id = mm.space_id
            and s.user_id = mm.user_id and s.status not in ('cancelled', 'ended'))) || ' with no membership yet (free days start at the first tick), ' || (select count(*) filter (where status = 'trialing') from subs) || ' in free days, '
      || (select count(*) filter (where status = 'active') from subs) || ' paid, ' || (select count(*) filter (where status = 'past_due') from subs) || ' past due, '
      || (select count(*) filter (where status = 'blocked') from subs) || ' blocked; '
      || (select count(*) from public.payments p where p.kind = 'membership' and p.status = 'success' and p.paid_at >= p_from and p.paid_at <= p_now)
      || ' payments since the first day' $$;
