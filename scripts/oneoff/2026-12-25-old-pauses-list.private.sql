-- Read-only: actions that had paused dates in the old app, from the member's move on, and what the new app did with
-- those days. The move brought the actions but not the dates (kind task_pause_dates in migration.issues). The output is
-- encrypted (go-live, step oneoff). 2026-12-25-old-pauses.sql puts the dates left back.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\set op_dates '(select i.old_id, d::date as day from migration.issues i cross join lateral jsonb_array_elements_text(i.detail -> ''pause_dates'') d where i.kind = ''task_pause_dates'' and not exists (select 1 from migration.old_goals g where g.id::text = i.old_id) union select g.id::text, d from migration.old_goals g cross join lateral unnest(g.pause_dates) d)'
\echo 'Actions'
select p.first_name, split_part(a.email, '@', 1) as email_name, f.name as family, p.gender, ms.role, ms.status, u.moved_at::date as moved,
       t.title, t.must, min(o.day) as paused_from, max(o.day) as paused_to,
       count(*) filter (where o.day >= private.member_date(t.space_id, t.owner_id)) as days_left,
       (select count(*) from public.task_days k where k.owner_id = t.owner_id and k.done and k.day >= u.moved_at::date
          and k.task_id in (select z.id from public.tasks z where z.series_id = t.series_id)) as ticks_since_move,
       bool_or(exists (select 1 from public.task_days k where k.task_id = t.id and k.done and k.day = private.member_date(t.space_id, t.owner_id))) as ticked_today,
       t.excused as skips_on_excused
  from :op_dates o
  join public.tasks t on t.series_id = migration.stable_uuid('series:' || o.old_id) and t.builtin is null
   and o.day >= t.effective_from and (t.effective_to is null or o.day <= t.effective_to)
  join migration.id_map u on u.old_table = 'users' and u.new_id = t.owner_id
  join auth.users a on a.id = t.owner_id
  join public.profiles p on p.id = t.owner_id
  join public.memberships ms on ms.user_id = t.owner_id and ms.space_id = t.space_id
  left join public.buddy_family_members bf on bf.user_id = a.id and bf.left_on is null
  left join public.buddy_families f on f.id = bf.family_id
 where o.day >= u.moved_at::date
 group by p.first_name, a.email, f.name, p.gender, ms.role, ms.status, u.moved_at, t.id, t.title, t.must, t.excused, t.owner_id, t.space_id, t.series_id
 order by family nulls last, p.first_name, t.title;
\echo 'Prayers paused in the old app: the new app has excused days for these'
select p.first_name, split_part(a.email, '@', 1) as email_name, p.gender, u.moved_at::date as moved, g.text, min(o.day) as paused_from, max(o.day) as paused_to,
       (select string_agg(x.starts_on || ' to ' || coalesce(x.ended_early_on, x.ends_on), ', ') from public.excused_periods x where x.user_id = a.id) as excused_days
  from :op_dates o
  join migration.old_goals g on g.id::text = o.old_id
  join migration.id_map u on u.old_table = 'users' and u.old_id = g.user_id::text
  join auth.users a on a.id = u.new_id
  join public.profiles p on p.id = a.id
 where o.day >= u.moved_at::date and lower(g.text) ~ '(pray|salah|salat|fajr|dhuhr|zuhr|asr|maghrib|isha)'
 group by p.first_name, a.id, a.email, p.gender, u.moved_at, g.id, g.text
 order by p.first_name, g.text;
\echo 'Days since the move with a paused action in them'
select p.first_name, split_part(a.email, '@', 1) as email_name, r.day, r.status, r.tasks_done || '/' || r.tasks_total as done, r.pct, r.must_missed, r.blocked,
       string_agg(distinct t.title || case when t.must then ' (MUST)' else '' end || case when k.done then ' ticked' else ' not ticked' end, '; ') as paused_actions,
       (select string_agg(m.kind || ' ' || m.status, ', ') from public.miss_items m where m.member_id = a.id and m.day = r.day) as owed
  from :op_dates o
  join public.tasks t on t.series_id = migration.stable_uuid('series:' || o.old_id) and t.builtin is null
   and o.day >= t.effective_from and (t.effective_to is null or o.day <= t.effective_to)
  join migration.id_map u on u.old_table = 'users' and u.new_id = t.owner_id
  join auth.users a on a.id = t.owner_id
  join public.profiles p on p.id = a.id
  join public.day_results r on r.space_id = t.space_id and r.user_id = t.owner_id and r.day = o.day
  left join public.task_days k on k.task_id = t.id and k.day = o.day
 where o.day >= u.moved_at::date
 group by p.first_name, a.id, a.email, r.day, r.status, r.tasks_done, r.tasks_total, r.pct, r.must_missed, r.blocked
 order by p.first_name, r.day;
\echo 'Pauses and requests already in the new app, for these members'
select p.first_name, q.start_day, q.end_day, q.all_actions, q.status, cardinality(q.series_ids) as actions
  from public.pause_requests q join public.profiles p on p.id = q.user_id
 where q.end_day >= date '2026-12-20' order by p.first_name, q.start_day;
rollback;
