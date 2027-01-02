-- Read-only, on the old app (Muheez, 1 Jan): how many weekly reviews one member saved there, and when. The old belt rule asked
-- for three in the last 30 days. Dates and counts only: never what a review says. Its whole output is encrypted
-- (old-app-lookup.yml). It names nobody: the member is found by part of a hash.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'Can this role see every review? (f = yes)'
select row_security_active('public.weekly_reviews') as hidden_rows_possible, count(*) as reviews_seen, count(distinct user_id) as people,
       max(updated_at)::date as newest from public.weekly_reviews;
\echo 'All members, reviews saved 2 to 31 December'
select n as reviews_each, count(*) as people from (select count(*) as n from public.weekly_reviews
  where (updated_at at time zone 'Africa/Lagos')::date between date '2026-12-02' and date '2026-12-31' group by user_id) x group by n order by n;
\echo 'The member'
select u.belt_level, u.belt_updated_at::date as belt_since, u.is_active, u.cohort_start_date from public.users u where left(md5(lower(u.username)), 10) = '0fccd421ab';
\echo 'Their reviews'
select r.week_key, to_char(r.created_at at time zone 'Africa/Lagos', 'DD Mon YYYY HH24:MI') as first_saved,
       to_char(r.updated_at at time zone 'Africa/Lagos', 'DD Mon YYYY HH24:MI') as last_saved
  from public.weekly_reviews r join public.users u on u.id = r.user_id where left(md5(lower(u.username)), 10) = '0fccd421ab' order by r.created_at;
rollback;
