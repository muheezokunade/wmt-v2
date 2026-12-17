-- F-02 step 2 drill (#478): this run's reminders still queued or being sent.
\set ON_ERROR_STOP on
select count(*) from public.notifications
 where dedupe_key like 'drill:f02:' || :'tag' || ':%' and push_status in ('queued', 'sending');
