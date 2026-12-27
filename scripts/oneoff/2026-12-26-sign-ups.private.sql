-- Read-only (Muheez, 26 Dec: sign-ups open today). Are sign-ups open, who changed that when, and how far has everyone who
-- saved a place or made an account since 26 December got: place saved, signed in, member, Welcome, rules, goals.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Names nobody here. Delete after use.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'Open now'
select public.season_open('2027') as open_now;
select a.action, to_char(a.created_at at time zone 'Africa/Lagos', 'Dy HH24:MI:SS') as at from public.audit_log a
 where a.action in ('season.opened', 'season.closed') order by a.created_at desc limit 6;
\echo 'All places saved so far, by day'
select (r.created_at at time zone 'Africa/Lagos')::date as day, count(*) from public.website_registrations r group by 1 order by 1;
\echo 'Today''s new accounts whose place was saved earlier'
select u.email, to_char(r.created_at at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI') as place_saved from auth.users u join public.website_registrations r on lower(r.email) = lower(u.email)
 where u.created_at >= '2026-12-26 00:00+01' order by r.created_at;
\echo 'Places saved on the Join form'
select to_char(r.created_at at time zone 'Africa/Lagos', 'Dy HH24:MI') as at, r.first_name, r.email, r.whatsapp,
       exists (select 1 from auth.users u where lower(u.email) = lower(r.email)) as has_account
  from public.website_registrations r where r.created_at >= '2026-12-26 00:00+01' order by r.created_at;
\echo 'Accounts made here, not by a move'
select to_char(u.created_at at time zone 'Africa/Lagos', 'Dy HH24:MI') as made, p.first_name, u.email,
       u.raw_app_meta_data ->> 'provider' as how, to_char(u.last_sign_in_at at time zone 'Africa/Lagos', 'Dy HH24:MI') as last_in,
       (select string_agg(m.status::text, ',') from public.memberships m where m.user_id = u.id) as member,
       (select max(to_char(c.accepted_at at time zone 'Africa/Lagos', 'Dy HH24:MI')) from public.covenant_acceptances c where c.user_id = u.id) as rules,
       (select count(*) from public.goals g where g.owner_id = u.id) as goals,
       (select private.first_counted_day(r.space_id, r.user_id) from private.rules_first r where r.user_id = u.id limit 1) as first_counted_day,
       (select string_agg(s.status::text || coalesce(' to ' || s.trial_ends_at::date, ''), ',') from public.subscriptions s where s.user_id = u.id) as membership
  from auth.users u left join public.profiles p on p.id = u.id
 where u.created_at >= '2026-12-26 00:00+01'
   and not exists (select 1 from migration.id_map i where i.old_table = 'users' and i.new_id = u.id)
 order by u.created_at;
rollback;
