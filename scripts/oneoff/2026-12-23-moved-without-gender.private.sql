-- Read-only (Reviewer, 23 Dec): one moved member's record said the wrong thing for brother or sister, and the old app
-- had nothing recorded for them. Lists everyone moved whose old record had nothing, with what the new app says, so
-- Muheez can check them. Names nobody here.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Delete after use.
begin transaction read only;
select p.first_name, p.gender as new_app, f.name as family, q.first_name as buddy, q.gender as buddy_is,
       (select count(*) from public.audit_log a where a.action = 'profile.gender_changed' and a.target_id = p.id) as changed_since
  from migration.id_map m
  join public.profiles p on p.id::text = m.new_id::text
  join public.memberships ms on ms.user_id = p.id and ms.status = 'active' and ms.space_id = (select id from public.spaces where slug = 'wmt')
  join migration.old_users u on u.id::text = m.old_id::text
  left join migration.old_user_profiles pr on pr.user_id = u.id
  left join migration.old_onboarding_profiles o on o.user_id = u.id
  left join public.buddy_family_members fm on fm.user_id = p.id and fm.space_id = ms.space_id and fm.left_on is null
  left join public.buddy_families f on f.id = fm.family_id
  left join public.buddy_pairs b on b.kind = 'buddy' and b.ended_on is null and p.id in (b.member_a, b.member_b)
  left join public.profiles q on q.id = case when b.member_a = p.id then b.member_b else b.member_a end
 where m.old_table = 'users' and coalesce(nullif(to_jsonb(o) ->> 'gender', ''), nullif(to_jsonb(pr) ->> 'gender', '')) is null
 order by 3, 1;
rollback;
