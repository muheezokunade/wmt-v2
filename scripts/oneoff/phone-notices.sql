-- Read-only counts (Reviewer, 27 Dec: the owner's notices show in the app but not on their phone). Do notices reach phones:
-- how many members have a phone switched on, since when, and what happened to each day's notices. No names, no addresses.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
select count(*) as members, count(*) filter (where d.n > 0) as with_a_phone_on, count(*) filter (where p.push_enabled) as push_allowed
  from (select distinct user_id from public.memberships where status = 'active') m
  join public.profiles p on p.id = m.user_id
  left join lateral (select count(*) as n from public.push_subscriptions s where s.user_id = m.user_id) d on true;
select (created_at at time zone 'Africa/Lagos')::date as phone_switched_on, count(*) as phones from public.push_subscriptions group by 1 order by 1;
select (created_at at time zone 'Africa/Lagos')::date as day, push_status::text as outcome, count(*) as notices, count(distinct user_id) as members
  from public.notifications where created_at > now() - interval '9 days' group by 1, 2 order by 1, 2;
rollback;
