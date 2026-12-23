-- Read-only (Reviewer, 23 Dec, asked by Muheez, who runs the group): which actions were left open on 22 December by anyone
-- marked missed with 80% or more. The Privacy page says the group's owner and admins can see actions. One set aside for
-- excused days stays private. Names nobody here.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Delete after use.
begin transaction read only;
select p.first_name, case when t.excused then 'private' else t.title end as action, t.must, coalesce(d.done, false) as done,
       d.ticked_at at time zone 'Africa/Lagos' as ticked, now_t.must as must_today, coalesce(now_d.done, false) as done_today
  from public.day_results r
  join public.profiles p on p.id = r.user_id
 cross join lateral private.tasks_on(r.space_id, r.user_id, r.day) o
  join public.tasks t on t.id = o.id
  left join public.task_days d on d.task_id = t.id and d.day = r.day
  left join lateral (select n.id, n.must from private.tasks_on(r.space_id, r.user_id, r.day + 1) n join public.tasks nt on nt.id = n.id
                      where nt.series_id = t.series_id limit 1) now_t on true
  left join public.task_days now_d on now_d.task_id = now_t.id and now_d.day = r.day + 1
 where r.space_id = (select id from public.spaces where slug = 'wmt') and r.day = '2026-12-22' and r.status = 'missed' and r.pct >= 80
   and (t.must or not coalesce(d.done, false))
 order by 1, 3 desc, 4, 2;
rollback;
