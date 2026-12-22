-- Read-only (Muheez, 22 Dec): what is owed for missed days just before it is cleared, and who is paired with whom, to
-- change one pair Muheez asked for. Names nobody here. PRIVATE: go-live encrypts the whole output. Delete after use.
begin transaction read only;
\pset format unaligned
\echo == owed
select p.first_name, i.id, i.kind, i.status, i.day, i.due_at, i.owner_id = i.member_id as own, i.submitted_via
  from public.miss_items i join public.profiles p on p.id = i.owner_id
 where i.space_id = (select id from public.spaces where slug = 'wmt') and i.status in ('open', 'submitted')
 order by 1, i.day, i.kind;
\echo == owed in other groups
select count(*) from public.miss_items where space_id <> (select id from public.spaces where slug = 'wmt') and status in ('open', 'submitted');
\echo == members and pairs
select p.id, p.first_name, p.gender, m.role, m.status, f.name as family,
       (select string_agg(q.first_name || ' (' || b.kind || ', since ' || b.started_on || ')', '; ')
          from public.buddy_pairs b join public.profiles q on q.id = case when b.member_a = p.id then b.member_b else b.member_a end
         where b.space_id = m.space_id and p.id in (b.member_a, b.member_b) and b.ended_on is null) as paired_with,
       (select string_agg(s.status::text, ',') from public.subscriptions s where s.space_id = m.space_id and s.user_id = p.id and s.status not in ('cancelled', 'ended')) as sub,
       (select string_agg(z.start_day || ' to ' || z.end_day, ', ') from public.pauses z where z.space_id = m.space_id and z.user_id = p.id and z.cancelled_at is null and z.end_day >= current_date) as paused
  from public.memberships m join public.profiles p on p.id = m.user_id
  left join public.buddy_family_members fm on fm.space_id = m.space_id and fm.user_id = p.id and fm.left_on is null
  left join public.buddy_families f on f.id = fm.family_id
 where m.space_id = (select id from public.spaces where slug = 'wmt') and m.status = 'active'
 order by f.name nulls last, 2;
rollback;
