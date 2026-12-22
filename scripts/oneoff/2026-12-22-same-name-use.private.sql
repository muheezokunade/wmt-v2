-- Read-only (Muheez, 22 Dec): moved members who haven't signed in, beside any other account with the same first name:
-- when each was last signed in and last used, and what was ticked on each day since 20 December, today included.
-- Names nobody here. PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Delete after use.
begin transaction read only;
\x on
with wmt as (select id from public.spaces where slug = 'wmt'),
moved as (
  select p.id, lower(btrim(p.first_name)) as name
    from migration.id_map m join auth.users u on u.id = m.new_id join public.profiles p on p.id = u.id
   where m.old_table = 'users' and u.last_sign_in_at is null
),
twins as (
  select p.id, moved.name, false as is_moved from moved join public.profiles p on lower(btrim(p.first_name)) = moved.name and p.id <> moved.id
),
both_sides as (
  select id, name, true as is_moved from moved where name in (select name from twins)
  union all select id, name, is_moved from twins
)
select b.name, b.is_moved, now() as checked_at, u.created_at, u.last_sign_in_at,
       (select max(greatest(s.created_at, s.refreshed_at at time zone 'UTC')) from auth.sessions s where s.user_id = b.id) as last_used,
       (select jsonb_agg(jsonb_build_object('group', sp.name, 'role', ms.role, 'status', ms.status))
          from public.memberships ms join public.spaces sp on sp.id = ms.space_id where ms.user_id = b.id) as groups,
       (select jsonb_agg(jsonb_build_object('day', x.day, 'ticked', x.ticked, 'actions', x.actions) order by x.day)
          from (select d.day, count(*) filter (where d.done) as ticked, count(*) as actions
                  from public.task_days d where d.owner_id = b.id and d.day >= date '2026-12-20' group by d.day) x) as ticks,
       (select jsonb_agg(jsonb_build_object('day', r.day, 'status', r.status, 'done', r.tasks_done, 'total', r.tasks_total) order by r.day)
          from public.day_results r where r.user_id = b.id and r.day >= date '2026-12-20') as closed_days
  from both_sides b join auth.users u on u.id = b.id
 order by b.name, b.is_moved desc;
rollback;
