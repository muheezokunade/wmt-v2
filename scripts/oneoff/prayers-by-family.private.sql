-- Read-only (Muheez, 27 Dec: "Did people intentionally leave out Solah or why?"): the five prayers on their own, by family, for the
-- last closed days. Totals only, no names: members are told the owner and admins see their actions only on a day they missed.
-- Days that didn't count (paused, leave, free, nothing to do) and prayers that weren't asked for are left out. Private because
-- it's about families; the output is encrypted to the Reviewer.
begin transaction read only;
set local statement_timeout = '50s';
\pset pager off
with d as (
  select r.space_id, r.user_id, r.day, f.name as family
    from public.day_results r join public.spaces s on s.id = r.space_id and s.slug = 'wmt'
    join public.buddy_family_members m on m.space_id = r.space_id and m.user_id = r.user_id and m.joined_on <= r.day and (m.left_on is null or r.day < m.left_on)
    join public.buddy_families f on f.id = m.family_id
   where r.day between date '2026-12-24' and date '2026-12-31' and r.status in ('perfect', 'met', 'missed', 'pardoned')
     and not private.is_excused(r.user_id, r.day)),
x as (
  select d.*, k.prayers, k.ticked from d cross join lateral (
    select count(*) as prayers, count(*) filter (where coalesce(c.done, false)) as ticked
      from private.tasks_on(d.space_id, d.user_id, d.day) t left join public.task_days c on c.task_id = t.id and c.day = d.day
     where t.builtin is not null) k where k.prayers > 0)
select coalesce(family, 'All families') as family, coalesce(day::text, 'all days') as day, sum(ticked) as ticked, sum(prayers) as prayers,
       round(100.0 * sum(ticked) / sum(prayers)) as pct, count(*) filter (where ticked = prayers) as all_five,
       count(*) filter (where ticked = 0) as none, count(*) filter (where ticked > 0 and ticked < prayers) as some
  from x group by grouping sets ((family, day), (family), (day), ()) having count(*) >= 3
 order by family nulls first, day nulls last;
rollback;
