-- Read-only (Muheez, 22 Dec), after 2026-12-22-find-one found nobody: the same person, by a wider spelling or by the
-- address they sign in with, in the new app and in the last copy of the old one. Names nobody here. Then, counts only:
-- how many new members would wait for "days count from the day after the rules" (rules-first).
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Delete after use.
begin transaction read only;
\x on
select 'new app' as found_in, p.first_name, p.gender, p.created_at::date as created, (u.last_sign_in_at is not null) as has_signed_in,
       (select string_agg(m.role || ' ' || m.status, '; ') from public.memberships m where m.user_id = p.id) as memberships
  from public.profiles p join auth.users u on u.id = p.id
 where split_part(u.email, '@', 1) ~* 'x|^f.*ola' or p.first_name ~* '^f.*(ola|sola|zola)' or coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name') ~* 'x|\mf\w*ola';
select 'old app' as found_in, pr.display_name, o.preferred_name, pr.gender, u.is_active, u.created_at::date as joined, split_part(u.email, '@', 1) ~* 'x' as x_in_address,
       (select f.name from migration.old_family_members fm join migration.old_families f on f.id = fm.family_id where fm.user_id = u.id) as family,
       (select max(c.date) from migration.old_checkins c where c.user_id = u.id and c.completed) as last_tick,
       (select max(p.month_start) from migration.old_membership_payments p where p.user_id = u.id and p.confirmed) as last_paid_month,
       exists (select 1 from migration.id_map m where m.old_table = 'users' and m.old_id = u.id::text) as moved
  from migration.old_users u left join migration.old_user_profiles pr on pr.user_id = u.id left join migration.old_onboarding_profiles o on o.user_id = u.id
 where split_part(u.email, '@', 1) ~* 'x|^f.*ola' or pr.display_name ~* '\mf\w*ola' or o.preferred_name ~* '\mf\w*ola';
select count(*) as would_wait
  from public.memberships m
 where m.status = 'active'
   and exists (select 1 from public.audit_log a where a.space_id = m.space_id and a.target_id = m.id and a.action = 'membership.join')
   and not exists (select 1 from public.covenant_acceptances c where c.space_id = m.space_id and c.user_id = m.user_id)
   and not exists (select 1 from public.onboarding o where o.space_id = m.space_id and o.user_id = m.user_id and o.from_old_app)
   and not exists (select 1 from public.task_days d where d.space_id = m.space_id and d.owner_id = m.user_id);
rollback;
