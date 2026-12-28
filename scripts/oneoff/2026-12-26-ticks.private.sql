-- Read-only: why a tick may not show. For each active member and each of the last 8 days: how the day closed, the ticks
-- the server has and when they were made and arrived, what blocked ticking, and when the app was last in touch. No name,
-- id or email is written here. The output is encrypted to the Reviewer (go-live, step oneoff).
begin transaction read only;
set local statement_timeout = '50s';
\pset pager off
\echo 'Each day, each member'
with who as (
  select m.space_id, m.user_id, p.first_name, private.member_date(m.space_id, m.user_id) as today
    from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
    join public.profiles p on p.id = m.user_id where m.status = 'active'),
days as (select w.*, (w.today - g)::date as day from who w cross join generate_series(0, 7) g)
select d.first_name, d.day, coalesce(r.status::text, '-') as closed_as, r.tasks_done || '/' || r.tasks_total as closed, r.blocked,
       t.done, t.off, to_char(t.first_at at time zone 'Africa/Lagos', 'DD HH24:MI') as first_tick, to_char(t.last_at at time zone 'Africa/Lagos', 'DD HH24:MI') as last_tick,
       to_char(t.arrived at time zone 'Africa/Lagos', 'DD HH24:MI') as last_arrived, round(extract(epoch from t.lag) / 60) as longest_wait_min, t.late,
       to_char(r.closed_at at time zone 'Africa/Lagos', 'DD HH24:MI') as closed_at, to_char(r.corrected_at at time zone 'Africa/Lagos', 'DD HH24:MI') as corrected_at
  from days d
  left join public.day_results r on r.space_id = d.space_id and r.user_id = d.user_id and r.day = d.day
  left join lateral (select count(*) filter (where k.done) as done, count(*) filter (where not k.done) as off, min(k.ticked_at) as first_at,
                            max(k.ticked_at) as last_at, max(k.synced_at) as arrived, max(k.synced_at - k.ticked_at) as lag,
                            count(*) filter (where (k.synced_at at time zone 'Africa/Lagos')::date > k.day) as late
                       from public.task_days k where k.owner_id = d.user_id and k.space_id = d.space_id and k.day = d.day) t on true
 where r.day is not null or t.done > 0 or t.off > 0
 order by d.first_name, d.user_id, d.day;
\echo 'What each member owed for days since 18 December'
select p.first_name, i.day, i.kind, i.status, i.member_id = i.owner_id as own_day, to_char(i.due_at at time zone 'Africa/Lagos', 'DD HH24:MI') as due,
       to_char(i.submitted_at at time zone 'Africa/Lagos', 'DD HH24:MI') as sent, to_char(i.confirmed_at at time zone 'Africa/Lagos', 'DD HH24:MI') as confirmed,
       to_char(i.voided_at at time zone 'Africa/Lagos', 'DD HH24:MI') as cleared
  from public.miss_items i join public.profiles p on p.id = i.owner_id join public.memberships m on m.user_id = i.owner_id and m.space_id = i.space_id and m.status = 'active'
 where i.day >= date '2026-12-18' order by p.first_name, i.day, i.kind;
\echo 'Blocked from ticking right now'
select p.first_name, count(*) as items, min(o.day) as oldest, string_agg(distinct o.kind::text, ',') as kinds
  from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt' join public.profiles p on p.id = m.user_id
  cross join lateral private.overdue_items(m.space_id, m.user_id, private.rules_now()) o
 where m.status = 'active' group by m.user_id, p.first_name order by p.first_name;
\echo 'When the app was last in touch, and on what'
select p.first_name, to_char(z.created_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI') as signed_in, to_char(coalesce(z.refreshed_at at time zone 'UTC', z.updated_at) at time zone 'Africa/Lagos', 'DD Mon HH24:MI') as last_in_touch,
       left(regexp_replace(z.user_agent, '^Mozilla/5.0 ', ''), 110) as device,
       (select count(*) from public.memberships y where y.user_id = m.user_id) as spaces
  from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt' join public.profiles p on p.id = m.user_id
  left join auth.sessions z on z.user_id = m.user_id
 where m.status = 'active' order by p.first_name, m.user_id, z.created_at;
rollback;
