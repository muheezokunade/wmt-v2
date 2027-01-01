-- Read-only, for the owner: who was put in a family or given a buddy since midnight in Lagos, by which admin, and when; and the
-- pairs made today. Names nobody here. PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Changes nothing.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'Changes today, by admin'
select coalesce(p.first_name, 'the app') as done_by, a.action, count(*),
       to_char(min(a.created_at) at time zone 'Africa/Lagos', 'HH24:MI') as first, to_char(max(a.created_at) at time zone 'Africa/Lagos', 'HH24:MI') as last
  from public.audit_log a left join public.profiles p on p.id = a.actor_id
 where a.created_at >= (date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos')
   and (a.action like 'family.%' or a.action like 'buddy_pair.%') and a.action <> 'family.message'
 group by 1, 2 order by 1, 2;
\echo 'Joined a family today'
select f.name as family, p.first_name, p.gender, to_char(fm.created_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') as added, fm.left_on
  from public.buddy_family_members fm join public.buddy_families f on f.id = fm.family_id join public.profiles p on p.id = fm.user_id
 where fm.created_at >= (date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos') order by 1, 4;
\echo 'Pairs made or ended today'
select f.name as family, a.first_name as one, a.gender as g1, b.first_name as other, b.gender as g2, bp.kind, bp.started_on, bp.ended_on,
       to_char(bp.created_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') as made
  from public.buddy_pairs bp left join public.buddy_families f on f.id = bp.family_id
  join public.profiles a on a.id = bp.member_a join public.profiles b on b.id = bp.member_b
 where bp.created_at >= (date_trunc('day', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos')
    or bp.ended_on >= (now() at time zone 'Africa/Lagos')::date order by 1, 9;
rollback;
