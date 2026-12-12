\set ON_ERROR_STOP on
begin;
\ir pick-member.sql

-- Virtual time and an isolated key exercise the actual queue helper without restarting
-- the global scheduler or disturbing a fixture's normally scheduled reminder.
select space_id, user_id, private.member_time_zone(space_id,user_id) as zone,
       (now() at time zone private.member_time_zone(space_id,user_id))::date as tonight,
       gen_random_uuid()::text as proof
from check_member \gset

select private.lock_at(:'space_id', :'user_id', :'tonight') - interval '1 hour' as lock_warning,
       (:'tonight'::date + time '23:45') at time zone :'zone' as quiet_now,
       (:'tonight'::date + 1 + time '05:00') at time zone :'zone' as quiet_end \gset

select set_config('wmt.test_now', :'lock_warning', true) is not null as clock_set \gset
-- Enable queueing for the fixture only, inside the rolled-back transaction.
update public.profiles set push_enabled = true where id = :'user_id';

select private.queue_notification(:'space_id', :'user_id', 'last_call', 'One hour to the lock',
  '1 more and today counts.', '/today', 'staging-check:lastcall:' || :'tonight' || ':' || :'proof', true);
select id as reminder from public.notifications
where user_id = :'user_id' and dedupe_key = 'staging-check:lastcall:' || :'tonight' || ':' || :'proof' \gset

-- The shared claim endpoint is not member-scoped. On staging, claim just this
-- inserted row and call the real outbox result RPC with a simulated success.
-- No sender invocation, provider call, or device deletion.
\if :{?local_claim}
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
values (:'user_id', 'https://example.test/staging-check/' || :'proof', 'local-test', 'local-test');
select exists(select 1 from public.claim_notifications(100) where id = :'reminder') as claimed \gset
\else
update public.notifications set push_status = 'sending'
where id = :'reminder' and user_id = :'user_id' and push_status = 'queued'
  and send_after <= private.rules_now()
returning true as claimed \gset
\endif
\if :claimed
\else
do $$begin raise exception 'Expected the fixture lock reminder to be eligible for claim.'; end$$;
\endif
select public.report_notification(:'reminder', true);
select private.queue_notification(:'space_id', :'user_id', 'last_call', 'One hour to the lock',
  '1 more and today counts.', '/today', 'staging-check:lastcall:' || :'tonight' || ':' || :'proof', true);
-- A duplicate result with a different timestamp must not replace the original.
select set_config('wmt.test_now', :'quiet_now', true) is not null as clock_set \gset
select public.report_notification(:'reminder', true);

select private.queue_notification(:'space_id', :'user_id', 'system', 'Quiet-hours proof',
  'Staging check only', '/today', 'staging-check:quiet:' || :'proof', false);
select private.queue_notification(:'space_id', :'user_id', 'last_call', 'Urgent quiet-hours proof',
  'Staging check only', '/today', 'staging-check:urgent:' || :'proof', true);

select count(*) = 1 and bool_and(id = :'reminder' and urgent and push_status = 'sent'
  and send_after = :'lock_warning'::timestamptz and sent_at = :'lock_warning'::timestamptz) as once_ok
from public.notifications where user_id = :'user_id' and dedupe_key = 'staging-check:lastcall:' || :'tonight' || ':' || :'proof' \gset
select count(*) = 2 and bool_and(send_after = case when urgent then :'quiet_now'::timestamptz else :'quiet_end'::timestamptz end) as quiet_ok
from public.notifications where user_id = :'user_id' and dedupe_key in ('staging-check:quiet:' || :'proof', 'staging-check:urgent:' || :'proof') \gset
\if :once_ok
\else
do $$begin raise exception 'Expected exactly one outbox result with the original timestamp.'; end$$;
\endif
\if :quiet_ok
\else
do $$begin raise exception 'Quiet hours must defer routine notifications to 05:00 and let urgent reminders through.'; end$$;
\endif

select 'Lock reminder: one row and one completion; repeat added 0.';
select 'Quiet hours (fixture local time): 23:45 routine waits until 05:00; urgent remains due at 23:45.';
select 'Staging used a fixture-only claim and simulated delivery result. The transaction was rolled back; no push or email was sent.';
select 'On your phone: install the staging-test app, sign in as a synthetic fixture, enable notifications in the app and OS, and leave an action incomplete before the lock. With the app in the background, verify one lock warning arrives about an hour before the fixture lock, tap it to open Today, and check that it also appears in the bell inbox. Repeat on iPhone and Android. A routine notification due during quiet hours should wait until 05:00 in the fixture time zone.';
rollback;
