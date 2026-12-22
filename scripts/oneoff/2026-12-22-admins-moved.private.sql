-- Read-only (Muheez, 22 Dec, "Which admin?"): the old app's admins on 20 December, and whether each is already in v2.
-- The 29 December rehearsal counts one admin with no running membership; the look-up of who is left out shows none.
-- Names nobody here. PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Delete after use.
begin transaction read only;
\x on
select coalesce(nullif(btrim(o.preferred_name), ''), pr.display_name) as name, pr.display_name,
       u.is_active as old_account_active,
       exists (select 1 from migration.id_map m where m.old_table = 'users' and m.old_id = u.id::text) as moved,
       (select max(p.month_start) from migration.old_membership_payments p
         where p.user_id = u.id and p.confirmed and p.confirmed_at is not null) as last_paid_month,
       -- In WMT on v2 with the same email, moved or not.
       (select ms.role::text || ', ' || ms.status::text from auth.users a
          join public.memberships ms on ms.user_id = a.id
          join public.spaces s on s.id = ms.space_id and s.slug = 'wmt'
         where lower(a.email) = lower(btrim(u.email)) limit 1) as in_v2_as
  from migration.old_users u
  left join migration.old_user_profiles pr on pr.user_id = u.id
  left join migration.old_onboarding_profiles o on o.user_id = u.id
 where u.is_admin
 order by moved, name;
rollback;
