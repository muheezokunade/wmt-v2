-- TWO-PAGES (#27, 23 Dec). READ-ONLY, counts only: what 20270222430000 would change.
\set ON_ERROR_STOP on
begin transaction read only;
with hit as (
  select t.id, t.owner_id, g.id as goal_id,
         (select count(*) from public.task_days d where d.task_id = t.id and d.done) as ticks
    from public.tasks t join public.goals g on g.id = t.goal_id
   where t.amount = 1 and t.title = 'Read 2 pages of Qur''an' and lower(btrim(g.target_unit)) = 'pages'
     and g.month >= date_trunc('month', private.rules_now() at time zone private.member_time_zone(g.space_id, g.owner_id))::date
)
select count(distinct owner_id) as members, count(distinct goal_id) as goals, count(*) as actions,
       coalesce(sum(ticks), 0) as days_already_ticked from hit;
commit;
