-- Read-only (Muheez, 24 Dec): everyone active who has never signed in to the new app, with their family, to follow up with.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Names nobody here. Delete after use.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
select coalesce(f.name, '(no family)') as family, p.first_name, p.gender, split_part(u.email, '@', 1) as email_name, m.role,
       (m.created_at at time zone 'Africa/Lagos')::timestamp(0) as joined
  from public.memberships m
  join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
  join public.profiles p on p.id = m.user_id
  join auth.users u on u.id = p.id
  left join public.buddy_family_members fm on fm.space_id = m.space_id and fm.user_id = m.user_id and fm.left_on is null
  left join public.buddy_families f on f.id = fm.family_id
 where m.status = 'active' and u.last_sign_in_at is null
 order by 1, 2;
rollback;
