-- Read-only, on the old app: one family's members, and which of them are stopped there (Muheez moved the whole family on
-- 23 Dec). Its output is encrypted (old-app-lookup.yml).
begin transaction read only;
set local statement_timeout = '40s';
\pset pager off
select f.name as family, u.username, p.display_name, p.gender, u.is_active, u.created_at::date as joined,
       (select max(c.date) from public.checkins c where c.user_id = u.id and c.completed) as last_tick,
       (select max(m.month_start) from public.membership_payments m where m.user_id = u.id and m.confirmed) as last_paid_month
  from public.wmt_family_members x join public.wmt_families f on f.id = x.family_id
  join public.users u on u.id = x.user_id left join public.user_profiles p on p.user_id = u.id
 where f.name ilike '%azm%' order by u.is_active, u.username;
rollback;
