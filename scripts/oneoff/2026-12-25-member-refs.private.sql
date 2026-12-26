-- Read only, its output encrypted to the Reviewer (.private.sql). A reference for each active member (md5 of the member's
-- id), so a reviewed one-off can name the right people without a name, an email or an id in this public repo.
begin transaction read only;
set local statement_timeout = '30s';
select md5(m.user_id::text) as ref, p.first_name, split_part(u.email, '@', 1) as email_name, p.gender, coalesce(f.name, '(no family)') as family,
       exists (select 1 from public.buddy_pairs b where b.space_id = m.space_id and b.kind = 'buddy' and b.ended_on is null
                and m.user_id in (b.member_a, b.member_b)) as has_buddy
  from public.memberships m
  join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
  join public.profiles p on p.id = m.user_id
  join auth.users u on u.id = m.user_id
  left join public.buddy_family_members a on a.space_id = m.space_id and a.user_id = m.user_id and a.left_on is null
  left join public.buddy_families f on f.id = a.family_id
 where m.status = 'active'
 order by family, p.first_name;
commit;
