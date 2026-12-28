-- Read-only counts (Reviewer, 27 Dec): what if the five prayers stood apart from the 80%? For the last 8 closed days that were judged:
-- how each day closed, and how it would have closed with (a) prayers out of the 80% and each one a must, (b) prayers out of the 80% only.
-- No names or ids.
begin transaction read only;
set local statement_timeout = '50s';
\pset pager off
with d as (
  select r.space_id, r.user_id, r.day, r.status::text as was
    from public.day_results r join public.spaces s on s.id = r.space_id and s.slug = 'wmt'
   where r.day >= current_date - 8 and r.status in ('perfect', 'met', 'missed', 'pardoned') and not r.blocked),
t as (
  select d.*, x.* from d cross join lateral (
    select count(*) filter (where k.builtin is null) as own, count(*) filter (where k.builtin is null and coalesce(c.done, false)) as own_done,
           count(*) filter (where k.builtin is not null) as pr, count(*) filter (where k.builtin is not null and coalesce(c.done, false)) as pr_done,
           coalesce(bool_or(k.must and k.builtin is null and not coalesce(c.done, false)), false) as own_must_left
      from private.tasks_on(d.space_id, d.user_id, d.day) k left join public.task_days c on c.task_id = k.id and c.day = d.day) x),
j as (
  select *, not own_must_left and own_done * 100 >= 80 * own as own_ok, pr_done = pr as prayers_ok from t)
select was, count(*) as days, count(distinct user_id) as members,
       count(*) filter (where own_ok and prayers_ok) as a_counts, count(*) filter (where not (own_ok and prayers_ok)) as a_missed,
       count(*) filter (where own_ok) as b_counts, count(*) filter (where not own_ok) as b_missed,
       count(*) filter (where own = 0) as no_action_of_their_own, count(*) filter (where own_ok and not prayers_ok) as only_a_prayer_unticked
  from j group by was order by was;
rollback;
