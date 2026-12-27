-- Read-only: is the app about to mark someone wrongly today, and did it yesterday? Run twice a day (Muheez's yes, 27 Dec,
-- until 10 January). For each active member: what counts today, and any sign that the app and not the member is the reason
-- a day looks bad. The output names members, so it is encrypted to the Reviewer (go-live, step oneoff). Changes nothing.
begin transaction read only;
set local statement_timeout = '50s';
\pset pager off
\echo 'TODAY: signs of something wrong'
with who as (
  select m.space_id, m.user_id, p.first_name, private.member_today(m.user_id) as today
    from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
    join public.profiles p on p.id = m.user_id where m.status = 'active'
), d as (
  select w.*, n.*, a.aside_own, a.own_all, o.off, f.since,
         exists (select 1 from public.pauses z where z.space_id = w.space_id and z.user_id = w.user_id and z.cancelled_at is null
                  and w.today between z.start_day and z.end_day) as paused,
         private.counts_on(w.space_id, w.user_id, w.today) as counts
    from who w
   cross join lateral (
     select count(*) filter (where t.builtin is null) as own, count(*) filter (where t.builtin is null and k.done) as own_done,
            count(*) filter (where t.builtin is not null) as prayers, count(*) filter (where t.builtin is not null and k.done) as prayers_done
       from private.tasks_on(w.space_id, w.user_id, w.today) t left join public.task_days k on k.task_id = t.id and k.day = w.today) n
   cross join lateral (
     select count(*) as own_all, count(*) filter (where private.set_aside_reason(w.space_id, w.user_id, t.series_id, t.excused, w.today) is not null) as aside_own
       from public.tasks t join public.goals g on g.id = t.goal_id
      where t.space_id = w.space_id and t.owner_id = w.user_id and t.builtin is null and g.month = date_trunc('month', w.today)::date
        and (g.dropped_from is null or w.today < g.dropped_from) and w.today >= t.effective_from and (t.effective_to is null or w.today <= t.effective_to)) a
   cross join lateral (select count(*) as off from public.task_days k where k.space_id = w.space_id and k.owner_id = w.user_id and k.day = w.today and not k.done) o
   cross join lateral (select min(t.effective_from) as since from public.tasks t where t.space_id = w.space_id and t.owner_id = w.user_id and t.builtin = 'fajr') f
)
select d.first_name, d.today, d.own_done || '/' || d.own as own, d.prayers_done || '/' || d.prayers as prayers, d.off as switched_off, x.sign
  from d cross join lateral (values
    ('every action of theirs is set aside, but the prayers count', d.counts and not d.paused and d.own_all > 0 and d.aside_own = d.own_all and d.prayers > 0),
    ('first day the prayers count', d.counts and not d.paused and d.since = d.today and d.prayers > 0),
    ('no action of their own counts, only the prayers', d.counts and not d.paused and d.own_all = 0 and d.prayers > 0),
    ('fully paused, but ticking', d.paused and exists (select 1 from public.task_days k where k.space_id = d.space_id and k.owner_id = d.user_id and k.day = d.today and k.done)),
    ('two or more ticks switched off', d.off >= 2),
    ('nothing to tick', d.counts and not d.paused and d.own + d.prayers = 0)) x(sign, is_so)
 where x.is_so order by x.sign, d.first_name;
\echo 'YESTERDAY: closed as missed'
with who as (
  select m.space_id, m.user_id, p.first_name, private.member_today(m.user_id) - 1 as day
    from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
    join public.profiles p on p.id = m.user_id where m.status = 'active')
select w.first_name, r.day, r.tasks_done || '/' || r.tasks_total as closed, r.must_missed, r.blocked,
       n.own_done || '/' || n.own as own, n.prayers_done || '/' || n.prayers as prayers, n.off,
       to_char(n.first_tick at time zone 'Africa/Lagos', 'DD HH24:MI') as first_made, to_char(n.last_tick at time zone 'Africa/Lagos', 'DD HH24:MI') as last_made,
       to_char(n.last_in at time zone 'Africa/Lagos', 'DD HH24:MI') as last_arrived,
       (select min(t.effective_from) from public.tasks t where t.space_id = w.space_id and t.owner_id = w.user_id and t.builtin = 'fajr') as prayers_since,
       (select count(*) from public.pause_requests q where q.space_id = w.space_id and q.user_id = w.user_id and q.status = 'approved' and r.day between q.effective_from and q.end_day) as pauses,
       n.done_now > r.tasks_done as more_ticks_than_closed
  from who w join public.day_results r on r.space_id = w.space_id and r.user_id = w.user_id and r.day = w.day and r.status = 'missed'
 cross join lateral (
   select count(*) filter (where t.builtin is null) as own, count(*) filter (where t.builtin is null and k.done) as own_done,
          count(*) filter (where t.builtin is not null) as prayers, count(*) filter (where t.builtin is not null and k.done) as prayers_done,
          count(*) filter (where k.done) as done_now, count(*) filter (where not k.done) as off,
          min(k.ticked_at) as first_tick, max(k.ticked_at) as last_tick, max(k.synced_at) as last_in
     from private.tasks_on(w.space_id, w.user_id, r.day) t left join public.task_days k on k.task_id = t.id and k.day = r.day) n
 order by w.first_name;
\echo 'YESTERDAY: every day, by status'
select r.status, count(*) from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
  join public.day_results r on r.space_id = m.space_id and r.user_id = m.user_id and r.day = private.member_today(m.user_id) - 1
 where m.status = 'active' group by 1 order by 1;
\echo 'Active members with no result for yesterday though it counted'
select p.first_name, private.member_today(m.user_id) - 1 as day from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
  join public.profiles p on p.id = m.user_id
 where m.status = 'active' and private.counts_on(m.space_id, m.user_id, private.member_today(m.user_id) - 1)
   and not exists (select 1 from public.day_results r where r.space_id = m.space_id and r.user_id = m.user_id and r.day = private.member_today(m.user_id) - 1)
 order by 1;
\echo 'Pauses made or ended in the last 24 hours'
select p.first_name, q.start_day, q.end_day, q.all_actions, q.status, q.created_at > now() - interval '24 hours' as new,
       coalesce(q.created_by is distinct from q.user_id and q.created_by is not null, false) as by_admin
  from public.pause_requests q join public.spaces s on s.id = q.space_id and s.slug = 'wmt' join public.profiles p on p.id = q.user_id
 where q.created_at > now() - interval '24 hours' or q.decided_at > now() - interval '24 hours' order by q.created_at;
\echo 'Blocked from ticking now, or something due in the next 14 hours'
select p.first_name, i.day, i.kind::text, i.status::text, to_char(i.due_at at time zone 'Africa/Lagos', 'DD HH24:MI') as due
  from public.miss_items i join public.spaces s on s.id = i.space_id and s.slug = 'wmt' join public.profiles p on p.id = i.owner_id
 where i.status = 'open' and i.due_at < now() + interval '14 hours' order by i.due_at, 1;
rollback;
