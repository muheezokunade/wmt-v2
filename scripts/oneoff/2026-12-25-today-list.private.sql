-- Read-only: what each active member has to tick today, and why anyone has only the five prayers or nothing: their actions by
-- month, the old app's last ones, and any pause or excused days. The output is encrypted (go-live, step oneoff).
begin transaction read only;
set local statement_timeout = '40s';
\pset pager off
\echo 'What each active member has today'
with who as (
  select m.space_id, m.user_id, p.first_name, split_part(a.email, '@', 1) as email_name, private.member_date(m.space_id, m.user_id) as day,
         a.last_sign_in_at
    from public.memberships m join public.profiles p on p.id = m.user_id join auth.users a on a.id = m.user_id
   where m.status = 'active')
select w.first_name, w.email_name, to_char(w.last_sign_in_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') as last_in,
       x.prayers, x.own, x.done, d.december as own_december, d.last_day as own_last_day, d.goals_december,
       o.old_total, o.old_running, o.old_last_end,
       private.is_excused(w.user_id, w.day) as excused,
       (select count(*) from public.pause_requests q where q.user_id = w.user_id and q.status = 'approved' and w.day between q.start_day and q.end_day) as pauses
  from who w
  left join lateral (select count(*) filter (where t.builtin is not null) as prayers, count(*) filter (where t.builtin is null) as own,
                            count(*) filter (where k.done) as done
                       from private.tasks_on(w.space_id, w.user_id, w.day) t
                       left join public.task_days k on k.task_id = t.id and k.day = w.day) x on true
  left join lateral (select count(*) filter (where t.effective_from <= date '2026-12-31' and coalesce(t.effective_to, date '2026-12-31') >= date '2026-12-01') as december,
                            max(coalesce(t.effective_to, date '2099-01-01')) as last_day,
                            (select count(*) from public.goals g where g.owner_id = w.user_id and g.month = date '2026-12-01' and g.dropped_from is null) as goals_december
                       from public.tasks t where t.owner_id = w.user_id and t.space_id = w.space_id and t.builtin is null) d on true
  left join lateral (select count(*) as old_total, count(*) filter (where coalesce(g.end_date, date '2099-01-01') >= date '2026-12-25') as old_running,
                            max(coalesce(g.end_date, date '2099-01-01')) as old_last_end
                       from migration.old_goals g join migration.id_map i on i.old_table = 'users' and i.old_id = g.user_id::text
                      where i.new_id = w.user_id) o on true
 order by x.own, x.prayers, w.first_name;
\echo 'Members with none of their own today: their old and new actions this season'
with who as (
  select m.space_id, m.user_id, p.first_name, private.member_date(m.space_id, m.user_id) as day
    from public.memberships m join public.profiles p on p.id = m.user_id where m.status = 'active')
select w.first_name, 'new' as app, t.title, t.schedule::text || coalesce(' ' || array_to_string(t.days, ','), '') as how_often, t.effective_from as starts, t.effective_to as ends
  from who w join public.tasks t on t.owner_id = w.user_id and t.space_id = w.space_id and t.builtin is null and coalesce(t.effective_to, w.day) >= date '2026-11-15'
 where not exists (select 1 from private.tasks_on(w.space_id, w.user_id, w.day) z where z.builtin is null)
union all
select w.first_name, 'old', g.text, array_to_string(g.schedule, ','), g.start_date, g.end_date
  from who w join migration.id_map i on i.old_table = 'users' and i.new_id = w.user_id join migration.old_goals g on g.user_id::text = i.old_id
 where coalesce(g.end_date, w.day) >= date '2026-11-15'
   and not exists (select 1 from private.tasks_on(w.space_id, w.user_id, w.day) z where z.builtin is null)
 order by 1, 2, 5, 3;
rollback;
