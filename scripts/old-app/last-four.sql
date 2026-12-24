-- Read-only, on the old app: who still has a running membership and is in none of the six families (Muheez, 24 Dec: look
-- up the last few by name before they move). Its output is encrypted (old-app-lookup.yml).
begin transaction read only;
set local statement_timeout = '40s';
\pset pager off
select u.username, p.display_name, p.gender, u.is_active, u.is_admin, u.created_at::date as joined, f.name as family,
       (select max(c.date) from public.checkins c where c.user_id = u.id and c.completed) as last_tick,
       m.last_paid_month
  from public.users u
  join (select user_id, max(month_start) as last_paid_month from public.membership_payments
         where confirmed and confirmed_at is not null group by user_id) m on m.user_id = u.id
  left join public.user_profiles p on p.user_id = u.id
  left join public.wmt_family_members x on x.user_id = u.id
  left join public.wmt_families f on f.id = x.family_id
 where m.last_paid_month + interval '1 month' > date '2026-12-24'
   and coalesce(lower(f.name), '') !~ '(falah|himmah|sabr|azm|barakah|ihsan)'
 order by u.is_active desc, u.username;
rollback;
