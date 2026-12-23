-- Read-only (Muheez, 23 Dec: pair two members): finds both by a few letters of the name, in the new app and in the last
-- copy of the old one, with what each account says about family, buddy and brother or sister. Names nobody here.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Delete after use.
begin transaction read only;
\x on
select 'new app' as found_in, p.id, p.first_name, p.gender, p.created_at::date as created, (u.last_sign_in_at is not null) as has_signed_in,
       (select string_agg(m.role || ' ' || m.status || coalesce(' in ' || f.name, ''), '; ') from public.memberships m
          left join public.buddy_family_members fm on fm.space_id = m.space_id and fm.user_id = p.id and fm.left_on is null
          left join public.buddy_families f on f.id = fm.family_id where m.user_id = p.id) as memberships,
       (select string_agg(q.first_name || ' since ' || b.started_on, '; ') from public.buddy_pairs b
          join public.profiles q on q.id = case when b.member_a = p.id then b.member_b else b.member_a end
         where p.id in (b.member_a, b.member_b) and b.kind = 'buddy' and b.ended_on is null) as buddy
  from public.profiles p join auth.users u on u.id = p.id
 where p.first_name ~* 'f.{1,2}z|sc' or u.raw_user_meta_data ->> 'full_name' ~* 'f.{1,2}z|sc';
select 'old app' as found_in, u.id, pr.display_name, to_jsonb(o) - 'user_id' ->> 'preferred_name' as preferred, to_jsonb(o) ->> 'gender' as gender,
       to_jsonb(pr) ->> 'gender' as profile_gender, u.is_active, u.created_at::date as joined,
       (select f.name from migration.old_family_members fm join migration.old_families f on f.id = fm.family_id where fm.user_id = u.id) as family,
       (select string_agg(q.display_name || ' ' || b.status, '; ') from migration.old_buddy_relationships b
          join migration.old_user_profiles q on q.user_id = case when b.user_one_id = u.id then b.user_two_id else b.user_one_id end
         where u.id in (b.user_one_id, b.user_two_id) and b.ended_at is null) as buddy,
       (select max(c.date) from migration.old_checkins c where c.user_id = u.id and c.completed) as last_tick,
       (select max(p.month_start) from migration.old_membership_payments p where p.user_id = u.id and p.confirmed) as last_paid_month,
       exists (select 1 from migration.id_map m where m.old_table = 'users' and m.old_id = u.id::text) as moved,
       exists (select 1 from auth.users a where lower(a.email) = lower(u.email)) as has_new_account
  from migration.old_users u left join migration.old_user_profiles pr on pr.user_id = u.id left join migration.old_onboarding_profiles o on o.user_id = u.id
 where pr.display_name ~* 'f.{1,2}z|sc' or to_jsonb(o) ->> 'preferred_name' ~* 'f.{1,2}z|sc' or to_jsonb(pr) ->> 'username' ~* 'f.{1,2}z|sc';
select (select count(*) from migration.old_users) as old_members_in_the_copy, (select max(created_at)::date from migration.old_users) as newest_of_them;
rollback;
