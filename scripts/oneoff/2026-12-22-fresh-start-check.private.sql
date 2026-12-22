-- Read-only (Muheez, 22 Dec): the moved members who first signed in on 22 December or haven't yet, and what 21 December
-- left them owing, before 2026-12-22-fresh-start.sql. Also WMT's owners and admins, whom he asked to have checked.
-- Names nobody here. PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Delete after use.
begin transaction read only;
\x on
with wmt as (select id from public.spaces where slug = 'wmt'),
cohort as (
  select u.id, p.first_name, u.last_sign_in_at
    from migration.id_map m
    join auth.users u on u.id = m.new_id
    join public.profiles p on p.id = u.id
   where m.old_table = 'users'
     and (u.last_sign_in_at is null or u.last_sign_in_at >= timestamptz '2026-12-21 23:45:00+00')
     and not exists (select 1 from auth.sessions s where s.user_id = u.id and s.created_at < timestamptz '2026-12-21 23:45:00+00')
     and not exists (select 1 from public.task_days d where d.owner_id = u.id and d.synced_at < timestamptz '2026-12-21 23:45:00+00')
)
select c.first_name, c.last_sign_in_at, ms.role, ms.status as membership,
       (select jsonb_agg(jsonb_build_object('day', r.day, 'status', r.status, 'done', r.tasks_done, 'total', r.tasks_total, 'blocked', r.blocked) order by r.day)
          from public.day_results r where r.space_id = wmt.id and r.user_id = c.id and r.day >= date '2026-12-20') as days,
       (select jsonb_agg(jsonb_build_object('day', i.day, 'kind', i.kind, 'status', i.status, 'due', i.due_at, 'owed_by_buddy', i.owner_id <> c.id) order by i.day, i.kind)
          from public.miss_items i where i.space_id = wmt.id and i.member_id = c.id) as owed_for_her_days,
       (select jsonb_agg(jsonb_build_object('day', i.day, 'kind', i.kind, 'status', i.status, 'due', i.due_at))
          from public.miss_items i where i.space_id = wmt.id and i.owner_id = c.id and i.member_id <> c.id) as owes_for_buddy,
       (select count(*) from public.task_days d where d.owner_id = c.id and d.done and d.day = date '2026-12-22') as ticked_today,
       (select jsonb_agg(jsonb_build_object('from', z.start_day, 'to', z.end_day, 'cancelled', z.cancelled_at is not null))
          from public.pauses z where z.space_id = wmt.id and z.user_id = c.id) as pauses,
       (select jsonb_agg(jsonb_build_object('day', q.day, 'status', q.status)) from public.pardon_requests q where q.space_id = wmt.id and q.member_id = c.id) as pardons,
       (select jsonb_agg(jsonb_build_object('moved', exists (select 1 from migration.id_map x where x.old_table = 'users' and x.new_id = p2.id),
                                            'last_sign_in', u2.last_sign_in_at, 'wmt', m2.status))
          from public.profiles p2 join auth.users u2 on u2.id = p2.id
          left join public.memberships m2 on m2.user_id = p2.id and m2.space_id = wmt.id
         where p2.id <> c.id and lower(btrim(p2.first_name)) = lower(btrim(c.first_name))) as same_first_name
  from cohort c cross join wmt
  left join public.memberships ms on ms.space_id = wmt.id and ms.user_id = c.id
 order by c.first_name;

select p.first_name, m.role, m.status
  from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
  join public.profiles p on p.id = m.user_id
 where m.role in ('owner', 'admin') order by m.role, p.first_name;
rollback;
