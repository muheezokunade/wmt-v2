-- Read-only (Muheez, 22 Dec): of the old-app members the 29 December move leaves out (no running membership), the ones
-- who may still be active: ticked in the 14 days to the 20 December export, an admin, or joined in the 30 days to it.
-- The same rule as scripts/migration/scope.sql. Names nobody here.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Delete after use.
begin transaction read only;
\x on
with left_out as (
  select u.* from migration.old_users u
   where not exists (select 1 from migration.old_membership_payments p
                      where p.user_id = u.id and p.confirmed and p.confirmed_at is not null
                        and p.month_start + interval '1 month' > date '2026-12-22')
     and not exists (select 1 from migration.id_map m where m.old_table = 'users' and m.old_id = u.id::text)
), facts as (
  select l.id, l.is_admin, l.is_active, l.created_at,
         (select max(c.date) from migration.old_checkins c where c.user_id = l.id and c.completed) as last_tick,
         (select count(distinct c.date) from migration.old_checkins c where c.user_id = l.id and c.completed) as days_with_ticks,
         (select max(p.month_start) from migration.old_membership_payments p where p.user_id = l.id and p.confirmed) as last_paid_month
    from left_out l
)
select coalesce(nullif(btrim(o.preferred_name), ''), pr.display_name) as name, pr.display_name,
       (select f.name from migration.old_family_members fm join migration.old_families f on f.id = fm.family_id where fm.user_id = x.id) as family,
       x.is_admin as admin, x.is_active as account_active, x.created_at::date as joined, x.last_tick, x.days_with_ticks, x.last_paid_month,
       (select count(*) from left_out) as left_out_in_all
  from facts x
  left join migration.old_user_profiles pr on pr.user_id = x.id
  left join migration.old_onboarding_profiles o on o.user_id = x.id
 where x.is_admin or x.last_tick > date '2026-12-20' - 14 or x.created_at > date '2026-12-20' - 30
 order by x.last_tick desc nulls last, x.created_at desc;
rollback;
