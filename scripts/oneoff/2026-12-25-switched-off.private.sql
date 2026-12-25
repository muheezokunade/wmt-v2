-- Read-only: members a move brought in as "left" and who are still out, with the reference returning.sql takes and anything
-- of theirs in the new app. The output is encrypted (go-live, step oneoff).
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
select p.first_name, split_part(a.email, '@', 1) as email_name, f.name as family, md5(x.old_id) as ref, m.status, m.role, x.moved_at::date as moved,
       u.is_active as old_active,
       (select max(c.date) from migration.old_checkins c where c.user_id::text = x.old_id and c.completed) as last_tick,
       a.last_sign_in_at,
       (select count(*) from public.covenant_acceptances c where c.user_id = a.id) as rules,
       (select string_agg(s.status || ' to ' || coalesce(s.current_period_end::date::text, '-') || case when s.payment_method_id is null then '' else ' card' end, ', ')
          from public.subscriptions s where s.user_id = a.id) as fee,
       (select count(*) from public.payments y where y.user_id = a.id and y.reference not like 'legacy-%') as new_payments,
       (select count(*) from public.pauses z where z.user_id = a.id) as pauses
  from migration.id_map x
  join auth.users a on a.id = x.new_id::uuid
  join public.memberships m on m.user_id = a.id and m.status = 'left'
  join public.profiles p on p.id = a.id
  left join migration.old_users u on u.id::text = x.old_id
  left join public.buddy_family_members bf on bf.user_id = a.id and bf.left_on is null
  left join public.buddy_families f on f.id = bf.family_id
 where x.old_table = 'users'
 order by f.name nulls last, p.first_name;
rollback;
