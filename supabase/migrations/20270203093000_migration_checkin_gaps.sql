-- MG-01/MG-02 follow-up (reviewer, 4 Dec): the first full dry run moved 70,784 of 71,036 check-ins.
-- Every old check-in of a moved member that has no row in v2 is now reported in migration.issues
-- with its reason, so the compare can show old = moved + not moved (with a reason) and nothing
-- unexplained. Reasons, in the order they are checked:
--   future            dated after the cutover (the old app had ticks ahead of time)
--   no_goal           its goal isn't in the export (deleted in the old app)
--   unknown_pillar    its goal's pillar isn't one of v2's four (reported in step 4 too)
--   prayer_builtin    a prayer action from the cutover month on: it became the built-in five (D-14)
--   outside_goal      its month has no action for the goal (the date is outside the goal's dates)
--   duplicate         the same action and day already has a check-in in v2 (the old app had two)
--   other             none of these: a bug to look at
-- Run after migration.run (and run_history); safe to run again (one report per check-in).

create function migration.report_checkin_gaps(p_cutover date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_cutover date := coalesce(p_cutover, (private.rules_now() at time zone 'Africa/Lagos')::date);
  v_this_month date := date_trunc('month', v_cutover)::date;
  v_counts jsonb;
begin
  drop table if exists mig_gaps;   -- called twice in one transaction (the dry run, a test)
  create temp table mig_gaps on commit drop as
  select c.id, c.goal_id, c.date, g.pillar, g.text, g.start_date, g.end_date,
         migration.new_id('tasks', c.goal_id || ':' || date_trunc('month', c.date)::date) as task_id
    from migration.old_checkins c
    join migration.id_map u on u.old_table = 'users' and u.old_id = c.user_id::text
    left join migration.old_goals g on g.id = c.goal_id
   where not exists (select 1 from public.task_days d where d.mutation_id = migration.stable_uuid('checkin:' || c.id));

  alter table mig_gaps add column reason text;
  update mig_gaps set reason = case
      when date > v_cutover then 'future'
      when pillar is null then 'no_goal'
      when lower(pillar) not in ('faith', 'health', 'learning', 'work') then 'unknown_pillar'
      when date_trunc('month', date)::date >= v_this_month
           and lower(text) ~ '(pray|salah|salat|fajr|dhuhr|zuhr|asr|maghrib|isha)' then 'prayer_builtin'
      when task_id is null then 'outside_goal'
      when exists (select 1 from public.task_days d where d.task_id = mig_gaps.task_id and d.day = mig_gaps.date) then 'duplicate'
      else 'other' end;

  perform migration.report('checkin_not_moved', 'checkins', id::text,
                           jsonb_build_object('reason', reason, 'date', date, 'goal_id', goal_id))
     from mig_gaps;

  select coalesce(jsonb_object_agg(reason, n), '{}'::jsonb) into v_counts
    from (select reason, count(*) as n from mig_gaps group by reason) x;
  return v_counts;
end;
$$;

revoke execute on function migration.report_checkin_gaps(date) from public, anon, authenticated;
