-- Read-only, run right after a move (24 and 29 Dec): who came over in the last day and what they arrived with, and anyone
-- who isn't in although their old membership is still running. The output is encrypted (go-live, step oneoff).
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo 'Came over in the last 24 hours'
select p.first_name, m.status, m.role, f.name as family, bf.joined_on,
       exists (select 1 from public.buddy_pairs b where b.space_id = m.space_id and m.user_id in (b.member_a, b.member_b) and b.ended_on is null) as has_buddy,
       (select count(*) from public.goals g where g.owner_id = m.user_id and g.dropped_from is null) as goals,
       st.coins, st.carried_streak, s.status as fee, s.current_period_end as paid_until,
       (select count(*) from public.miss_items i where i.owner_id = m.user_id and i.status in ('open', 'submitted')) as open_items
  from migration.id_map x
  join public.memberships m on m.user_id = x.new_id::uuid
  join public.profiles p on p.id = m.user_id
  left join public.buddy_family_members bf on bf.user_id = m.user_id and bf.space_id = m.space_id and bf.left_on is null
  left join public.buddy_families f on f.id = bf.family_id
  left join public.member_stats st on st.user_id = m.user_id and st.space_id = m.space_id
  left join lateral (select status, current_period_end from public.subscriptions s0 where s0.user_id = m.user_id and s0.space_id = m.space_id
                      order by (s0.ended_at is null) desc, s0.created_at desc limit 1) s on true
 where x.old_table = 'users' and x.moved_at > now() - interval '24 hours'
 order by f.name nulls last, p.first_name;

\echo 'Not in, although the old membership is still running'
select p.first_name, m.status, x.moved_at::date as moved, o.last_paid_month
  from migration.id_map x
  join public.memberships m on m.user_id = x.new_id::uuid and m.status <> 'active'
  join public.profiles p on p.id = m.user_id
  join (select user_id, max(month_start) as last_paid_month from migration.old_membership_payments
         where confirmed and confirmed_at is not null group by user_id) o on o.user_id::text = x.old_id
 where x.old_table = 'users' and o.last_paid_month + interval '1 month' > (now() at time zone 'Africa/Lagos')::date
 order by p.first_name;
rollback;
