-- NEWCOMER-OLD-EMAIL: someone who already used v2 when their old account is moved, such as a person who joined as a newcomer
-- on 30 December and whose old-app payment was confirmed after the 29th. Included by move-steps.sql, after migration.run.
-- As in "Move me" (MOVE-OWNER, migration.keep_v2_days), their own v2 days win: from their first one, no old action, tick or
-- goal is added. What came before still moves.
--
-- Only people with goals of their own from BEFORE they were first moved. Someone moved on 29 December who ticks the
-- next morning has none, so a second run of that night never cuts short the actions they brought with them.
-- Someone who only ticked prayers in v2 has set nothing there, so their old goals still come.
drop table if exists own_v2;
create temp table own_v2 as
select * from (
  select s.id as old_id, s.email, im.new_id as uid,
         exists (select 1 from public.tasks t where t.owner_id = im.new_id and t.builtin is null and t.created_at < im.moved_at
                    and not exists (select 1 from migration.id_map x where x.old_table = 'tasks' and x.new_id = t.id)) as has_goals,
         exists (select 1 from public.task_days d where d.owner_id = im.new_id and d.synced_at < im.moved_at
                    and not exists (select 1 from migration.id_map x where x.old_table = 'tasks' and x.new_id = d.task_id)) as has_ticks
    from scope_old s join migration.id_map im on im.old_table = 'users' and im.old_id = s.id::text) o
 where has_goals or has_ticks;
do $$
declare
  p record;
  v_from date;
begin
  for p in select * from own_v2 where has_goals order by email loop
    perform migration.keep_v2_days(p.email);
    v_from := migration.v2_from(p.uid);
    -- A moved goal left with no action would stand empty beside their own.
    with gone as (
      delete from public.goals g using migration.id_map im
       where im.old_table = 'goals' and im.new_id = g.id and g.owner_id = p.uid and g.month >= date_trunc('month', v_from)::date
         and not exists (select 1 from public.tasks t where t.goal_id = g.id)
      returning g.id)
    delete from migration.id_map im using gone where im.old_table = 'goals' and im.new_id = gone.id;
    -- They have planned these months themselves, so December's old goals aren't carried into them.
    insert into private.month_plans (space_id, user_id, month, planned_at)
    select distinct g.space_id, g.owner_id, g.month, now() from public.goals g
     where g.owner_id = p.uid and g.month >= date_trunc('month', v_from)::date and g.kept_from is null and g.dropped_from is null
       and not exists (select 1 from migration.id_map x where x.old_table = 'goals' and x.new_id = g.id)
    on conflict (space_id, user_id, month) do update set planned_at = coalesce(private.month_plans.planned_at, excluded.planned_at);
  end loop;
end $$;
select count(*) as already_in_v2, count(*) filter (where has_goals) as own_goals_kept from own_v2 \gset
\echo 'Already used v2 before this move (count):' :already_in_v2 '- with their own goals, which are kept:' :own_goals_kept
