-- OLD-PAUSES (Muheez's yes, 25 Dec). In the old app a member could pause one action for some dates. The move brought the
-- action but not the dates, so it counts again. This puts back the days that are left, to 31 December, as an approved
-- pause of "some actions": set aside, not in the day's total, a MUST doesn't apply.
--   * From the member's today. An action already ticked today counts today and is set aside from tomorrow.
--   * Left out: anyone not active, days with a full pause, and actions already in an approved pause.
--   * Closed days aren't touched, nothing is sent, the fee doesn't move, and the member can cancel it.
-- Safe to run twice. Prints counts only.
begin;
set local lock_timeout = '4s';
set local statement_timeout = '30s';
set local search_path = '';
create temp table op_days on commit drop as
with dates as (
  select i.old_id, d::date as day from migration.issues i
    cross join lateral jsonb_array_elements_text(i.detail -> 'pause_dates') d
   where i.kind = 'task_pause_dates' and not exists (select 1 from migration.old_goals g where g.id::text = i.old_id)
  union
  select g.id::text, d from migration.old_goals g cross join lateral unnest(g.pause_dates) d)
select distinct t.space_id, t.owner_id, t.id as task_id, t.series_id, o.day
  from dates o
  join public.tasks t on t.series_id = migration.stable_uuid('series:' || o.old_id) and t.builtin is null
   and o.day >= t.effective_from and (t.effective_to is null or o.day <= t.effective_to)
  join migration.id_map u on u.old_table = 'users' and u.new_id = t.owner_id
  join public.memberships m on m.space_id = t.space_id and m.user_id = t.owner_id and m.status = 'active'
  join public.goals g on g.id = t.goal_id and (g.dropped_from is null or g.dropped_from > o.day)
 where o.day between private.member_date(t.space_id, t.owner_id) and date '2026-12-31'
   and not exists (select 1 from public.task_days k where k.task_id = t.id and k.day = o.day and k.done)
   and not private.action_paused(t.space_id, t.owner_id, t.series_id, o.day)
   and not exists (select 1 from public.pauses z where z.space_id = t.space_id and z.user_id = t.owner_id and z.cancelled_at is null
                      and o.day between z.start_day and z.end_day);
-- Runs of days in a row, then one pause for the actions of a member that share the same run.
create temp table op_runs on commit drop as
select space_id, owner_id, start_day, end_day, array_agg(distinct task_id) as task_ids, array_agg(distinct series_id) as series_ids
  from (select space_id, owner_id, series_id, (array_agg(task_id order by day desc))[1] as task_id, min(day) as start_day, max(day) as end_day
          from (select *, day - (row_number() over (partition by owner_id, series_id order by day))::integer as run from op_days) d
         group by space_id, owner_id, series_id, run) r
 group by space_id, owner_id, start_day, end_day;
with made as (
  insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, task_ids, series_ids, reason, status, effective_from, decided_at)
  select space_id, owner_id, start_day, end_day, false, task_ids, series_ids,
         'Paused in the old app before the move, carried over.', 'approved', start_day, now() from op_runs
  returning id, space_id, user_id, start_day, end_day, series_ids),
logged as (
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  select space_id, null, 'pause.carried_over', 'pause_requests', id,
         jsonb_build_object('member', user_id, 'from', start_day, 'end', end_day, 'actions', cardinality(series_ids)) from made returning 1)
select (select count(distinct user_id) from made) as members, (select count(*) from made) as pauses,
       (select coalesce(sum(cardinality(series_ids)), 0) from made) as actions, (select count(*) from logged) as logged;
-- Every one of those days must now be set aside, or nothing is kept.
do $$
begin
  if exists (select 1 from op_days d where not private.action_paused(d.space_id, d.owner_id, d.series_id, d.day)) then
    raise exception 'a paused day still counts';
  end if;
end $$;
commit;
