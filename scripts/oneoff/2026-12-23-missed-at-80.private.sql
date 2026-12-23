-- Read-only (Reviewer, 23 Dec, asked by Muheez): who was marked missed on 22 December with 80% or more, and why.
-- Two things can do that: a MUST left open, or something overdue when the day closed. Names nobody here, and lists no
-- member's own actions: only the prayers' names, and "own action" for the rest.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Delete after use.
begin transaction read only;
\echo The day
select left(r.user_id::text, 4) as id, p.first_name, r.tasks_done || '/' || r.tasks_total as done, r.pct, r.must_missed, r.blocked,
       r.closed_at at time zone 'Africa/Lagos' as closed, r.corrected_at at time zone 'Africa/Lagos' as corrected,
       private.lock_at(r.space_id, r.user_id, r.day) at time zone 'Africa/Lagos' as locked_at
  from public.day_results r join public.profiles p on p.id = r.user_id
 where r.space_id = (select id from public.spaces where slug = 'wmt') and r.day = '2026-12-22' and r.status = 'missed' and r.pct >= 80
 order by 2;
\echo What was overdue when the day closed
select left(r.user_id::text, 4) as id, o.kind, o.day, o.due_at at time zone 'Africa/Lagos' as due, i.status, i.created_at at time zone 'Africa/Lagos' as asked,
       i.confirmed_at at time zone 'Africa/Lagos' as confirmed, i.bailed_at at time zone 'Africa/Lagos' as cleared, i.member_id = r.user_id as own_day
  from public.day_results r
 cross join lateral private.overdue_items(r.space_id, r.user_id, private.lock_at(r.space_id, r.user_id, r.day)) o
  left join public.miss_items i on i.id = o.id
 where r.space_id = (select id from public.spaces where slug = 'wmt') and r.day = '2026-12-22' and r.status = 'missed' and r.pct >= 80
 order by 1, 4;
\echo The actions that day: MUSTs and anything not done
select left(r.user_id::text, 4) as id, case when to_jsonb(t) ->> 'builtin' is not null then t.title else 'own action' end as action, t.must, t.anchor,
       coalesce(d.done, false) as done, d.ticked_at at time zone 'Africa/Lagos' as ticked, d.synced_at at time zone 'Africa/Lagos' as reached_us,
       t.effective_from
  from public.day_results r
 cross join lateral private.tasks_on(r.space_id, r.user_id, r.day) t
  left join public.task_days d on d.task_id = t.id and d.day = r.day
 where r.space_id = (select id from public.spaces where slug = 'wmt') and r.day = '2026-12-22' and r.status = 'missed' and r.pct >= 80
   and (t.must or not coalesce(d.done, false))
 order by 1, 3 desc, 2;
\echo What they owe now, and today so far
select left(r.user_id::text, 4) as id, (select string_agg(o.kind || ' for ' || o.day, ', ') from private.overdue_items(r.space_id, r.user_id, now()) o) as overdue_now,
       (select count(*) from private.tasks_on(r.space_id, r.user_id, r.day + 1)) as actions_today,
       (select count(*) from public.task_days d where d.owner_id = r.user_id and d.space_id = r.space_id and d.day = r.day + 1 and d.done) as ticked_today
  from public.day_results r
 where r.space_id = (select id from public.spaces where slug = 'wmt') and r.day = '2026-12-22' and r.status = 'missed' and r.pct >= 80
 order by 1;
\echo The day before, for the same people
select left(r.user_id::text, 4) as id, q.day, q.status, q.tasks_done || '/' || q.tasks_total as done, q.blocked, q.must_missed
  from public.day_results r join public.day_results q on q.space_id = r.space_id and q.user_id = r.user_id and q.day between '2026-12-20' and '2026-12-21'
 where r.space_id = (select id from public.spaces where slug = 'wmt') and r.day = '2026-12-22' and r.status = 'missed' and r.pct >= 80
 order by 1, 2;
rollback;
