-- Read-only: which of the ticks the Missed days page calls late came over with the move (MOVED-NOT-LATE, #830 29 Dec 17:05).
-- Each tick's lock time is worked out once per member, as LATE-FAST does. Totals only, no names.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem.
begin transaction read only;
set local statement_timeout = '60s';
select count(*) as old_checkins, count(distinct user_id) as their_members from migration.old_checkins;
with zones as materialized (
  select m.space_id, m.user_id, coalesce(s.lock_time, time '23:00') as lock_time, private.member_time_zone(m.space_id, m.user_id) as tz
    from public.memberships m left join public.space_settings s on s.space_id = m.space_id),
late as materialized (
  select t.owner_id, t.day, t.ticked_at, t.synced_at, t.mutation_id
    from public.task_days t join zones z on z.space_id = t.space_id and z.user_id = t.owner_id
    cross join lateral (select ((t.day + case when z.lock_time <= time '02:00' then 1 else 0 end) + z.lock_time) at time zone z.tz as lock_at) k
   where t.done and t.synced_at > now() - interval '90 days' and t.ticked_at < k.lock_at and t.synced_at > k.lock_at),
movers as materialized (select new_id, min(moved_at) as first_moved from migration.id_map where old_table = 'users' group by new_id),
copies as materialized (select migration.stable_uuid('checkin:' || id) as id from migration.old_checkins),
kinds as (
  select l.owner_id, l.day,
         case when m.new_id is null then '4 never moved'
              when exists (select 1 from migration.id_map i where i.old_table = 'users' and i.new_id = l.owner_id and i.moved_at = l.synced_at) then '1 came with the first move'
              when c.id is not null then '2 came with a later move'
              when l.ticked_at < m.first_moved then '3a moved member, made before the move, no match'
              else '3b moved member, made after the move' end as kind
    from late l left join movers m on m.new_id = l.owner_id left join copies c on c.id = l.mutation_id)
select kind, count(*) as ticks, count(distinct (owner_id, day)) as days, count(distinct owner_id) as members from kinds group by 1 order by 1;
select count(*) as ticks_without_a_membership from public.task_days t
 where t.done and t.synced_at > now() - interval '90 days'
   and not exists (select 1 from public.memberships m where m.space_id = t.space_id and m.user_id = t.owner_id);
rollback;
