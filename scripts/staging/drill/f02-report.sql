-- F-02 step 2 drill (#478): what happened to this run's reminders. Sent per minute (one run sends at
-- most about 47 at one device each, so more than that in a minute means the extra runs got their own
-- 50 requests), the status counts, and the time from the first to the last send.
\set ON_ERROR_STOP on
\pset footer off
\echo '== Sent per minute (UTC)'
select date_trunc('minute', sent_at) as minute, count(*) as sent
  from public.notifications
 where dedupe_key like 'drill:f02:' || :'tag' || ':%' and push_status = 'sent'
 group by 1 order by 1;
\echo '== Status of the drill reminders'
select push_status, count(*), max(left(error, 120)) as an_error
  from public.notifications
 where dedupe_key like 'drill:f02:' || :'tag' || ':%'
 group by 1 order by 1;
\echo '== First to last send'
select min(sent_at) as first_sent, max(sent_at) as last_sent,
       to_char(max(sent_at) - min(sent_at), 'HH24:MI:SS') as took,
       count(*) filter (where push_status = 'sent') as sent
  from public.notifications
 where dedupe_key like 'drill:f02:' || :'tag' || ':%';
