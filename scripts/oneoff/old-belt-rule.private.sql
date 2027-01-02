-- Read-only: would the old app's belt rule give a moved member a new belt? The rule it ran on the 1st of each month,
-- for the day before: 30-day cycles since the first day, and, over all days and over the last 30, the share of ticks done;
-- no missed day in the last 30; a buddy. Green: 3 cycles, over 85%, over 85%, none missed. Yellow: 1 cycle, over 80%.
-- (Green also asked for 3 weekly reviews in those 30 days. Those didn't move, so they're not counted here.)
-- Counts only. The output is encrypted to the Reviewer (go-live, step oneoff).
begin transaction read only;
set local statement_timeout = '50s';
\pset pager off
\echo 'The old belt rule'
with who as (
  select m.space_id, m.user_id, p.first_name from public.memberships m
    join public.spaces s on s.id = m.space_id and s.slug = 'wmt' join public.profiles p on p.id = m.user_id
    join public.onboarding o on o.user_id = m.user_id and o.space_id = m.space_id and o.from_old_app where m.status = 'active'),
d as (select w.*, r.day, r.status, r.tasks_done, r.tasks_total,
             exists (select 1 from public.pardon_requests q where q.space_id = w.space_id and q.member_id = w.user_id and q.day = r.day and q.status = 'granted') as pardoned
        from who w join public.day_results r on r.space_id = w.space_id and r.user_id = w.user_id
       where r.day >= date '2026-04-01' and r.status in ('perfect', 'met', 'missed') and r.tasks_total > 0),
e as (select d.*, x.up_to from d cross join (values (date '2026-10-31'), (date '2026-11-30'), (date '2026-12-31')) x(up_to) where d.day <= x.up_to)
select e.first_name, e.up_to, min(e.day) as first_day, floor((e.up_to - min(e.day) + 1) / 30.0)::int as cycles, count(*) as days,
       round(100.0 * sum(e.tasks_done) / sum(e.tasks_total), 1) as pct_all,
       count(*) filter (where e.day > e.up_to - 30) as days_30,
       round(100.0 * sum(e.tasks_done) filter (where e.day > e.up_to - 30) / nullif(sum(e.tasks_total) filter (where e.day > e.up_to - 30), 0), 1) as pct_30,
       count(*) filter (where e.day > e.up_to - 30 and e.status = 'missed' and not e.pardoned) as missed_30,
       count(*) filter (where e.day > e.up_to - 30 and e.status = 'missed' and e.pardoned) as pardoned_30,
       string_agg(to_char(e.day, 'DD Mon'), ', ' order by e.day) filter (where e.day > e.up_to - 30 and e.status = 'missed') as which,
       exists (select 1 from public.buddy_pairs b where b.space_id = e.space_id and e.user_id in (b.member_a, b.member_b)) as had_buddy,
       (select b.belt from public.member_belts b where b.space_id = e.space_id and b.user_id = e.user_id order by b.rank desc limit 1) as belt_now
  from e group by e.space_id, e.user_id, e.first_name, e.up_to order by e.first_name, e.user_id, e.up_to;
rollback;
