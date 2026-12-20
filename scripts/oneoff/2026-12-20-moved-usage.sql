-- Read-only (Muheez 20 Dec 21:52): how many members have moved, signed in, and used the app since the move.
with moved as (
  select m.new_id as id from migration.id_map m join public.profiles p on p.id = m.new_id where m.old_table = 'users'
), usage as (
  select mv.id, p.first_name, f.name as family,
         u.last_sign_in_at,
         (select count(*) from public.task_days t where t.owner_id = mv.id and t.day >= date '2026-12-20'
            and t.synced_at > timestamptz '2026-12-20 01:00+01') as ticks_since_move,
         (select max(t.day) from public.task_days t where t.owner_id = mv.id and t.day >= date '2026-12-20'
            and t.synced_at > timestamptz '2026-12-20 01:00+01') as last_tick_day
    from moved mv
    join public.profiles p on p.id = mv.id
    left join auth.users u on u.id = mv.id
    left join public.buddy_family_members bm on bm.user_id = mv.id and bm.left_on is null
    left join public.buddy_families f on f.id = bm.family_id
)
select count(*) as moved,
       count(*) filter (where last_sign_in_at is not null) as signed_in,
       count(*) filter (where ticks_since_move > 0) as ticked_since_move,
       count(*) filter (where last_tick_day = date '2026-12-20') as ticked_today
  from usage;

with moved as (
  select m.new_id as id from migration.id_map m join public.profiles p on p.id = m.new_id where m.old_table = 'users'
)
select f.name as family, p.first_name,
       case when u.last_sign_in_at is null then 'not signed in yet'
            when exists (select 1 from public.task_days t where t.owner_id = mv.id and t.day >= date '2026-12-20'
                          and t.synced_at > timestamptz '2026-12-20 01:00+01') then 'signed in and ticking'
            else 'signed in, no ticks yet' end as status
  from moved mv
  join public.profiles p on p.id = mv.id
  left join auth.users u on u.id = mv.id
  left join public.buddy_family_members bm on bm.user_id = mv.id and bm.left_on is null
  left join public.buddy_families f on f.id = bm.family_id
 order by f.name, status, p.first_name;
