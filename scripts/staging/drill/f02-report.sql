-- F-02: count deliveries and time both the first 80 and the complete drill.
\set ON_ERROR_STOP on
\pset footer off
\echo '== Sent per minute (UTC)'
select date_trunc('minute', sent_at) as minute, count(*) as sent
  from public.notifications
 where dedupe_key like 'drill:f02:' || :'tag' || ':%' and push_status = 'sent'
 group by 1 order by 1;
\echo '== Status of the drill reminders'
select push_status, count(*)
  from public.notifications
 where dedupe_key like 'drill:f02:' || :'tag' || ':%'
 group by 1 order by 1;
\echo '== First to last send'
select min(sent_at) as first_sent, max(sent_at) as last_sent,
       to_char(max(sent_at) - min(sent_at), 'HH24:MI:SS') as took,
       count(*) filter (where push_status = 'sent') as sent
  from public.notifications
 where dedupe_key like 'drill:f02:' || :'tag' || ':%';
select max(sent_at) - min(sent_at) as first_80
  from (select sent_at from public.notifications
         where dedupe_key like 'drill:f02:' || :'tag' || ':%' and push_status = 'sent'
         order by sent_at limit 80) t having count(*) = 80;
