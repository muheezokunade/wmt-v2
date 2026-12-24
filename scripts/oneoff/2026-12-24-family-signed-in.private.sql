-- Read-only (Muheez, 24 Dec: how many people in the Azm family haven't signed in at all?): how many of each family's people
-- have never signed in, and who they are in that one family, to follow up with.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Names nobody here. Delete after use.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'Each family'
select coalesce(f.name, '(no family)') as family, m.status, count(*) as people,
       count(*) filter (where u.last_sign_in_at is null) as never_signed_in
  from public.memberships m
  join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
  join auth.users u on u.id = m.user_id
  left join public.buddy_family_members fm on fm.space_id = m.space_id and fm.user_id = m.user_id and fm.left_on is null
  left join public.buddy_families f on f.id = fm.family_id
 group by 1, 2 order by 1, 2;

\echo 'Azm, one by one'
select p.first_name, p.gender, split_part(u.email, '@', 1) as email_name, m.status, m.role,
       (u.last_sign_in_at at time zone 'Africa/Lagos')::timestamp(0) as last_signed_in,
       exists (select 1 from auth.sessions s where s.user_id = u.id) as signed_in_now,
       (x.moved_at at time zone 'Africa/Lagos')::timestamp(0) as moved
  from public.buddy_families f
  join public.buddy_family_members fm on fm.family_id = f.id and fm.left_on is null
  join public.memberships m on m.space_id = fm.space_id and m.user_id = fm.user_id
  join public.profiles p on p.id = m.user_id
  join auth.users u on u.id = p.id
  left join migration.id_map x on x.old_table = 'users' and x.new_id::text = p.id::text
 where f.name ilike '%azm%'
 order by u.last_sign_in_at nulls first, p.first_name;
rollback;
