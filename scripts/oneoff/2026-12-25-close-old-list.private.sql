-- OLD-ACCOUNTS-CLOSE, part 1, for everyone moved so far (Muheez, 25 Dec: deactivate all the moved accounts in the old app).
-- Reads only: the old-app accounts that are linked to a v2 account, still active in the export the last move brought, and not
-- an admin's. The same rules as scripts/migration/close-old-list.sql, without its one-night window.
-- And, for one question about a buddy: who has no buddy now, by family.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Names nobody here. Delete after use.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'Each move'
select date_trunc('hour', m.moved_at at time zone 'Africa/Lagos') as moved, count(*) as moved_accounts,
       count(*) filter (where u.id is null) as not_in_export,
       count(*) filter (where u.id is not null and coalesce(u.is_active, true)) as still_active,
       count(*) filter (where u.id is not null and coalesce(u.is_active, true) and coalesce(u.is_admin, false)) as of_them_admins
  from migration.id_map m left join migration.old_users u on u.id::text = m.old_id
 where m.old_table = 'users' group by 1 order by 1;
\echo 'Each family'
select coalesce(f.name, '(no family)') as family, count(*) as moved_accounts,
       count(*) filter (where coalesce(u.is_active, true) and not coalesce(u.is_admin, false)) as to_close
  from migration.id_map m
  join migration.old_users u on u.id::text = m.old_id
  left join public.buddy_family_members fm on fm.user_id::text = m.new_id::text and fm.left_on is null
  left join public.buddy_families f on f.id = fm.family_id
 where m.old_table = 'users' group by 1 order by 1;
\echo 'The list'
select count(*) as members, '{' || coalesce(string_agg(m.old_id, ',' order by m.old_id), '') || '}' as old_ids
  from migration.id_map m
  join migration.old_users u on u.id::text = m.old_id
 where m.old_table = 'users' and coalesce(u.is_active, true) and not coalesce(u.is_admin, false);
\echo 'No buddy now'
select coalesce(f.name, '(no family)') as family, string_agg(coalesce(p.first_name, '?'), ', ' order by p.first_name) as no_buddy
  from public.memberships m
  join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
  join public.profiles p on p.id = m.user_id
  left join public.buddy_family_members fm on fm.space_id = m.space_id and fm.user_id = m.user_id and fm.left_on is null
  left join public.buddy_families f on f.id = fm.family_id
 where m.status = 'active'
   and not exists (select 1 from public.buddy_pairs b where b.space_id = m.space_id and b.kind = 'buddy' and b.ended_on is null and m.user_id in (b.member_a, b.member_b))
 group by 1 order by 1;
rollback;
