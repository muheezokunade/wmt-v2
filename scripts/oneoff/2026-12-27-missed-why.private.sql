-- Read-only: did the platform cause a missed day? For each active member whose day since 24 December closed as missed: every
-- action that counted, whether it's one of the five prayers, when it first counted for them, and its tick (made, arrived,
-- or switched off again). Then who had actions ticked and switched off again, and whether the day would have been met with
-- them. No name, id or email is written here. The output is encrypted to the Reviewer (go-live, step oneoff).
begin transaction read only;
set local statement_timeout = '50s';
\pset pager off
\echo 'Missed days, action by action'
with who as (
  select m.space_id, m.user_id, p.first_name from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
    join public.profiles p on p.id = m.user_id where m.status = 'active')
select w.first_name, r.day, r.tasks_done || '/' || r.tasks_total as closed, r.blocked, t.title, t.builtin::text as prayer, t.must,
       (select min(z.effective_from) from public.tasks z where z.series_id = t.series_id and z.owner_id = t.owner_id) as counts_since,
       k.done, to_char(k.ticked_at at time zone 'Africa/Lagos', 'DD HH24:MI:SS') as made, to_char(k.synced_at at time zone 'Africa/Lagos', 'DD HH24:MI:SS') as arrived
  from who w join public.day_results r on r.space_id = w.space_id and r.user_id = w.user_id and r.day >= date '2026-12-24' and r.status = 'missed'
  cross join lateral private.tasks_on(w.space_id, w.user_id, r.day) t
  left join public.task_days k on k.task_id = t.id and k.day = r.day
 order by w.first_name, r.day, k.ticked_at nulls last, t.title;
\echo 'Ticked and switched off again, since 20 December'
with who as (
  select m.space_id, m.user_id, p.first_name from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
    join public.profiles p on p.id = m.user_id where m.status = 'active')
select w.first_name, r.day, r.status, r.tasks_done || '/' || r.tasks_total as closed, x.off, r.must_missed,
       100 * (r.tasks_done + x.off) >= 80 * r.tasks_total as enough_with_them, x.what
  from who w join public.day_results r on r.space_id = w.space_id and r.user_id = w.user_id and r.day >= date '2026-12-20'
  cross join lateral (select count(*) as off, string_agg(t.title || ' ' || to_char(k.ticked_at at time zone 'Africa/Lagos', 'HH24:MI:SS'), '; ' order by k.ticked_at) as what
                        from public.task_days k join public.tasks t on t.id = k.task_id
                       where k.space_id = w.space_id and k.owner_id = w.user_id and k.day = r.day and not k.done) x
 where x.off > 0 order by r.status, w.first_name, r.day;
\echo 'Members whose five prayers first counted on or after 24 December'
with who as (
  select m.space_id, m.user_id, p.first_name from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
    join public.profiles p on p.id = m.user_id where m.status = 'active')
select w.first_name, f.since, r.day, r.status, r.tasks_done || '/' || r.tasks_total as closed, r.must_missed,
       n.own_done || '/' || n.own as own, n.prayers_done || '/' || n.prayers as prayers
  from who w
  cross join lateral (select min(t.effective_from) as since from public.tasks t where t.space_id = w.space_id and t.owner_id = w.user_id and t.builtin = 'fajr') f
  join public.day_results r on r.space_id = w.space_id and r.user_id = w.user_id and r.day >= f.since
  cross join lateral (select count(*) filter (where t.builtin is null) as own, count(*) filter (where t.builtin is null and k.done) as own_done,
                             count(*) filter (where t.builtin is not null) as prayers, count(*) filter (where t.builtin is not null and k.done) as prayers_done
                        from private.tasks_on(w.space_id, w.user_id, r.day) t left join public.task_days k on k.task_id = t.id and k.day = r.day) n
 where f.since >= date '2026-12-24' order by r.status, w.first_name, r.day;
rollback;
