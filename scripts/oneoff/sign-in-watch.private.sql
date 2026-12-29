-- Read-only (Muheez, 29 Dec): sign-in emails and sign-ins today, and in the last hours. For Goal-Setting Night: tell Muheez if the
-- emails pass 200 (Brevo's free plan sends 300 a day). Auth's own log counts each email; the second count is a floor, one per person.
-- Brevo's own page is the exact number: staging's codes and mail sent from its other keys count there too. Counts only, but PRIVATE:
-- go-live encrypts the whole output to ops/oneoff-recipient.pem. Delete after 31 December.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\pset format csv
\echo 'Now'
select to_char(now() at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI') as lagos;
\echo 'Auth''s log since midnight Lagos, and since midnight UTC'
select a.payload ->> 'action' as action, coalesce(a.payload #>> '{traits,provider}', '') as how,
       count(*) filter (where a.created_at >= date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos') as since_lagos_midnight,
       count(*) filter (where a.created_at >= date_trunc('day', now() at time zone 'UTC') at time zone 'UTC') as since_utc_midnight
  from auth.audit_log_entries a where a.created_at >= now() - interval '26 hours' group by 1, 2 order by 3 desc;
\echo 'The log''s oldest and newest line (empty: Auth keeps none here, so only the floor below counts)'
select min(created_at) as oldest, max(created_at) as newest, count(*) as lines from auth.audit_log_entries;
\echo 'People sent a code (a floor)'
select count(*) filter (where at >= date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos') as today,
       count(*) filter (where at >= now() - interval '24 hours') as last_24h, count(*) filter (where at >= now() - interval '1 hour') as last_hour,
       count(*) filter (where at >= now() - interval '15 minutes') as last_15_minutes
  from (select greatest(u.confirmation_sent_at, u.recovery_sent_at) as at from auth.users u) x;
\echo 'Sign-ins and new accounts'
select count(*) filter (where s.created_at >= date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos') as sign_ins_today,
       count(distinct s.user_id) filter (where s.created_at >= date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos') as people_today,
       count(*) filter (where s.created_at >= now() - interval '15 minutes') as last_15_minutes from auth.sessions s;
select coalesce(u.raw_app_meta_data ->> 'provider', '?') as how, count(*) as new_accounts_today,
       count(*) filter (where u.last_sign_in_at is null) as never_got_in,
       count(*) filter (where exists (select 1 from public.memberships m where m.user_id = u.id and m.status = 'active')) as members
  from auth.users u where u.created_at >= date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos' group by 1 order by 2 desc;
rollback;
