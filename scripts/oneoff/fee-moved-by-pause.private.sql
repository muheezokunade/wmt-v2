-- Read-only (Reviewer, 28 Dec): whose fee date has moved because of a pause that still stands, and by how many days in all.
-- Output has names, so it's private: encrypted to the Reviewer. Changes nothing.
begin transaction read only;
set local statement_timeout = '50s';
\pset pager off
\pset null '-'
with m as (
  select a.space_id, a.actor_id as user_id, (a.details ->> 'pause')::uuid as pause_id, a.created_at,
         case a.action when 'subscription.paused_fee_moved' then 1 else -1 end * (a.details ->> 'days')::int as days
    from public.audit_log a join public.spaces s on s.id = a.space_id and s.slug = 'wmt'
   where a.action in ('subscription.paused_fee_moved', 'subscription.pause_cancelled_fee_moved_back')),
p as (select space_id, user_id, sum(days) as days, min(created_at) as first_moved, max(created_at) as last_moved,
             count(distinct pause_id) as pauses from m group by 1, 2)
select pr.first_name, mb.status as member, p.days as days_moved, p.pauses,
       to_char(p.last_moved at time zone 'Africa/Lagos', 'DD Mon HH24:MI') as last_moved,
       sub.status as fee, sub.current_period_end as paid_until, sub.next_charge_at as next_charge, sub.trial_ends_at as free_until,
       (select string_agg(z.start_day || ' to ' || z.end_day || case when z.cancelled_at is null then '' else ' (ended)' end, ', ' order by z.start_day)
          from public.pauses z where z.space_id = p.space_id and z.user_id = p.user_id) as pauses_list
  from p join public.profiles pr on pr.id = p.user_id
  left join public.memberships mb on mb.space_id = p.space_id and mb.user_id = p.user_id
  left join lateral (select * from public.subscriptions x where x.space_id = p.space_id and x.user_id = p.user_id order by x.created_at desc limit 1) sub on true
 order by p.days = 0, lower(pr.first_name);
rollback;
