-- Read-only (Muheez, 24 Dec: some people on the Members page have no name): everyone there with none, and what each
-- account says about who it is. Also the buddy pairs the move couldn't make because a record was missing something.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Names nobody here. Delete after use.
begin transaction read only;
set local statement_timeout = '30s';
\x on
select u.email, u.raw_user_meta_data ->> 'full_name' as google_name, u.created_at::timestamp(0) as created, u.last_sign_in_at::timestamp(0) as last_sign_in,
       m.role, m.status, m.created_at::timestamp(0) as joined, p.gender, f.name as family,
       pr.display_name as old_name, to_jsonb(o) ->> 'preferred_name' as old_preferred, ou.is_active as old_active,
       (im.old_id is not null) as moved,
       (select count(*) from public.goals g where g.owner_id = p.id and g.dropped_from is null) as goals,
       (select count(*) from public.task_days d where d.owner_id = p.id) as ticks,
       (select string_agg(s.status::text || ' to ' || coalesce(s.current_period_end::date::text, '-'), '; ') from public.subscriptions s where s.user_id = p.id) as membership
  from public.memberships m
  join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
  join public.profiles p on p.id = m.user_id
  join auth.users u on u.id = p.id
  left join public.buddy_family_members fm on fm.space_id = m.space_id and fm.user_id = p.id and fm.left_on is null
  left join public.buddy_families f on f.id = fm.family_id
  left join migration.id_map im on im.old_table = 'users' and im.new_id::text = p.id::text
  left join migration.old_users ou on ou.id::text = im.old_id
  left join migration.old_user_profiles pr on pr.user_id::text = im.old_id
  left join migration.old_onboarding_profiles o on o.user_id::text = im.old_id
 where nullif(btrim(p.first_name), '') is null
 order by m.status, m.created_at;
select i.run_at::timestamp(0), i.detail, b.status, b.started_at::date, b.ended_at::timestamp(0),
       pa.first_name as a, pa.gender as a_gender, md5(pa.id::text) as a_ref, ma.status as a_status, pb.first_name as b, pb.gender as b_gender, md5(pb.id::text) as b_ref, mb.status as b_status,
       (select count(*) from public.buddy_pairs x where x.kind = 'buddy' and x.ended_on is null and (pa.id in (x.member_a, x.member_b) or pb.id in (x.member_a, x.member_b))) as pairs_now
  from migration.issues i
  join migration.old_buddy_relationships b on b.id::text = i.old_id
  left join public.profiles pa on pa.id::text = migration.new_id('users', b.user_one_id::text)::text
  left join public.profiles pb on pb.id::text = migration.new_id('users', b.user_two_id::text)::text
  left join public.memberships ma on ma.user_id = pa.id and ma.space_id = (select id from public.spaces where slug = 'wmt')
  left join public.memberships mb on mb.user_id = pb.id and mb.space_id = (select id from public.spaces where slug = 'wmt')
 where i.kind = 'pair_breaks_rules' and i.old_table = 'buddy_relationships';
select p.first_name, md5(p.id::text) as ref, m.status, f.name as family, p.gender
  from public.memberships m join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt' join public.profiles p on p.id = m.user_id
  left join public.buddy_family_members fm on fm.space_id = m.space_id and fm.user_id = p.id and fm.left_on is null left join public.buddy_families f on f.id = fm.family_id
 where m.role = 'member' and m.status = 'active' and p.gender is null;
rollback;
