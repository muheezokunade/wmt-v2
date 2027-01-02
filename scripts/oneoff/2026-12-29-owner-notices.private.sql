-- Read-only (Reviewer, 29 Dec): the owner says no notification reached their phone today, and asked why. The owner's own notices
-- since 26 December and what became of each, whether a phone is switched on for them, and when it last took one. Nobody else's.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. No endpoints or keys are read out.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\set who '(select m.user_id, m.space_id from public.memberships m where m.role = ''owner'' and m.status = ''active'')'
\echo 'Phones switched on:'
select to_char(s.created_at at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI') as switched_on, to_char(s.last_used_at at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI') as last_took_one,
       split_part(split_part(s.endpoint, '/', 3), '.', 1) as service, left(s.user_agent, 90) as phone, p.push_enabled
  from :who w join public.profiles p on p.id = w.user_id left join public.push_subscriptions s on s.user_id = w.user_id order by s.created_at;
\echo 'Notices by topic switched off:'
select t.* from public.notification_settings t join :who w using (user_id);
\echo 'Notices since 26 December:'
select to_char(n.created_at at time zone 'Africa/Lagos', 'Dy HH24:MI') as made, to_char(n.send_after at time zone 'Africa/Lagos', 'Dy HH24:MI') as due,
       to_char(n.sent_at at time zone 'Africa/Lagos', 'Dy HH24:MI') as sent, n.kind, n.topic, n.push_status, n.push_attempts as tries, n.title, left(n.error, 80) as error
  from public.notifications n join :who w on w.user_id = n.user_id and w.space_id = n.space_id
 where n.created_at >= timestamptz '2026-12-26 00:00 Africa/Lagos' order by n.created_at;
\echo 'Tasks due today and ticked:'
select count(*) as due_today, count(*) filter (where exists (select 1 from public.task_days c where c.task_id = t.id and c.owner_id = w.user_id and c.day = (now() at time zone 'Africa/Lagos')::date and c.done)) as ticked
  from :who w cross join lateral private.tasks_on(w.space_id, w.user_id, (now() at time zone 'Africa/Lagos')::date) t;
rollback;
