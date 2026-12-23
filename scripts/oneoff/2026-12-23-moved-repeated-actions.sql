-- MOVED-ACTIONS (Reviewer, #27, 23 Dec). READ-ONLY, counts only: how many moved members have added an action since
-- the move that repeats one of theirs, with the same words in the same goal. Their goals page hid the moved actions
-- and said "Add one", so some may have.
--
-- Same words: capitals, spacing and punctuation don't count. A moved action the member only edited keeps its series,
-- so it isn't a repeat; nor are two that were already the same in the old app. An action worded differently isn't
-- counted as a repeat: "added any action" is the most it could be.
\set ON_ERROR_STOP on
begin transaction read only;

with moved as (
  select t.id, t.owner_id, t.goal_id, t.series_id, t.title, m.moved_at
    from migration.id_map m join public.tasks t on t.id = m.new_id
   where m.old_table = 'tasks' and t.goal_id is not null
), added as (
  select t.*
    from public.tasks t
   where t.builtin is null and not t.one_off
     and exists (select 1 from moved o where o.goal_id = t.goal_id and t.created_at > o.moved_at)
     and not exists (select 1 from moved o where o.owner_id = t.owner_id and (o.id = t.id or o.series_id = t.series_id))
), said as (
  -- Each action once, with its latest words and end: an edited action has a row for each version.
  select distinct on (goal_id, series_id) goal_id, series_id, owner_id, effective_to,
         btrim(regexp_replace(lower(title), '[[:space:][:punct:]]+', ' ', 'g')) as words
    from public.tasks where goal_id in (select goal_id from moved)
   order by goal_id, series_id, effective_from desc, created_at desc
), repeats as (
  select a.owner_id, a.goal_id, a.series_id,
         a.live and bool_or(o.live) as both_on,
         exists (select 1 from public.task_days d join public.tasks t on t.id = d.task_id
                  where t.goal_id = a.goal_id and t.series_id = a.series_id and d.done) as ticked
    from (select s.*, s.effective_to is null or s.effective_to >= private.member_today(s.owner_id) as live
            from said s where (s.goal_id, s.series_id) in (select goal_id, series_id from added)) a
    join (select s.*, s.effective_to is null or s.effective_to >= private.member_today(s.owner_id) as live
            from said s where (s.goal_id, s.series_id) in (select goal_id, series_id from moved)) o
      on o.goal_id = a.goal_id and o.words = a.words
   group by a.owner_id, a.goal_id, a.series_id, a.live
)
select 1 as n, 'moved members with actions from the old app' as what, count(distinct owner_id) as members, count(distinct series_id) as actions from moved
union all
select 2, 'added any action to a moved goal since the move', count(distinct owner_id), count(distinct series_id) from added
union all
select 3, 'added one that repeats a moved action', count(distinct owner_id), count(*) from repeats
union all
select 4, '  of those, both are still on, so there is one more to tick', count(distinct owner_id), count(*) from repeats where both_on
union all
select 5, '  of those still on, the repeat already has a tick', count(distinct owner_id), count(*) from repeats where both_on and ticked
order by n;

rollback;
