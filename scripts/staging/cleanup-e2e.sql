-- Daily on STAGING, after cleanup-e2e.mjs. Counts only.
-- 1. The shared test member (qa-e2e@example.test) stays, but their missed-day items older than
--    yesterday go (keep the last day), so the admin queue holds only what's current.
-- 2. A notification report: what the sender did with the queue (D-08: anything queued more than
--    3 hours before it could be sent expires; "sent late" must be 0).
\set ON_ERROR_STOP on
\if :{?dry_run}
\else
  \set dry_run 0
\endif
select count(*) as shared_test_member_items_older_than_yesterday
  from public.miss_items i join auth.users u on u.id = i.member_id
 where u.email = 'qa-e2e@example.test' and i.day < (now() at time zone 'Africa/Lagos')::date - 1;
select :'dry_run' = '1' as dry \gset
\if :dry
  \echo 'Dry run (pull request): nothing removed.'
\else
  delete from public.miss_items i using auth.users u
   where u.id = i.member_id and u.email = 'qa-e2e@example.test' and i.day < (now() at time zone 'Africa/Lagos')::date - 1;
\endif

\echo 'Admin missed-days queue now (WMT Space): open and to confirm, by test or real member:'
select case when u.email ~* '^qa-(e2e|signup)' then 'test members' else 'other members' end as whose,
       count(*) filter (where i.status = 'open') as open,
       count(*) filter (where i.status = 'open' and i.due_at < now()) as overdue,
       count(*) filter (where i.status = 'submitted') as to_confirm
  from public.miss_items i join auth.users u on u.id = i.member_id
 where i.space_id = (select id from public.spaces where slug = 'wmt')
 group by 1 order by 1;

\echo 'Notifications by status (last 7 days, by when they were due):'
select push_status, count(*) as notifications,
       count(*) filter (where send_after < now() - interval '1 day') as due_over_a_day_ago
  from public.notifications where send_after > now() - interval '7 days'
 group by 1 order by 1;
\echo 'Sent more than 3 hours after they were due (must be 0):'
select count(*) as sent_late from public.notifications
 where push_status = 'sent' and sent_at > send_after + interval '3 hours';
select count(*) as still_queued_older_than_3_hours from public.notifications
 where push_status = 'queued' and send_after < now() - interval '3 hours';

-- The sender's claim, tried and rolled back: an error here is what stops the notify Worker.
\echo 'Sender check (rolled back, nothing claimed):'
begin;
select count(*) as claimable_now,
       count(*) filter (where cardinality(array(select jsonb_array_elements(devices))) > 0) as with_a_device
  from public.claim_notifications(500);
rollback;
