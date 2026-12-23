-- Read-only, on the old app (Muheez, 23 Dec): one stopped member whose username didn't match. Accounts whose username,
-- name or email could be theirs, for the Reviewer to choose from. Its output is encrypted (old-app-lookup.yml).
begin transaction read only;
set local statement_timeout = '40s';
\pset pager off
select u.username, p.display_name, u.email, p.gender, u.is_active, u.created_at::date as joined, md5(u.id::text) as ref,
       (select max(c.date) from public.checkins c where c.user_id = u.id and c.completed) as last_tick,
       (select count(*) from public.goals g where g.user_id = u.id and (g.end_date is null or g.end_date >= date '2026-12-24')) as goals_still_open,
       (select count(*) from public.penalties x where x.user_id = u.id and x.settled_at is null) as owed,
       (select f.name from public.wmt_family_members m join public.wmt_families f on f.id = m.family_id where m.user_id = u.id limit 1) as family,
       (select max(m.month_start) from public.membership_payments m where m.user_id = u.id and m.confirmed) as last_paid_month
  from public.users u left join public.user_profiles p on p.user_id = u.id
 where concat_ws(' ', u.username, p.display_name, u.email) ~* 'm[ou]+t+[aeo]*l+' or u.username ~ '97'
 order by 1;
rollback;
