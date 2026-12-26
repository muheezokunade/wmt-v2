-- Read-only, on the old app (Reviewer, 26 Dec): is there anything left for the last run to bring over, now that the main
-- address has changed? Counts only: no names, emails or ids. Its output is encrypted all the same (old-app-lookup.yml).
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'Payments confirmed, by Lagos day:'
select (confirmed_at at time zone 'Africa/Lagos')::date as day, count(*) as payments, count(distinct user_id) as people,
       max(confirmed_at at time zone 'Africa/Lagos')::time(0) as last_at
  from public.membership_payments where confirmed and confirmed_at >= '2026-12-19 00:00+01' group by 1 order by 1;
\echo 'Still waiting to be confirmed, by month paid for:'
select month_start, count(*) as payments from public.membership_payments where not coalesce(confirmed, false) and month_start >= '2026-11-01' group by 1 order by 1;
\echo 'Accounts still switched on, and how many of them have a month running past 25 December:'
select count(*) as switched_on, count(*) filter (where u.is_admin) as admins, count(*) filter (where r.running) as with_a_running_month,
       count(*) filter (where u.created_at >= '2026-12-24 00:00+01') as joined_since_24_december
  from public.users u
  cross join lateral (select exists (select 1 from public.membership_payments p where p.user_id = u.id and p.confirmed and p.confirmed_at is not null
                                        and p.month_start + interval '1 month' > date '2026-12-25') as running) r
 where coalesce(u.is_active, true);
rollback;
