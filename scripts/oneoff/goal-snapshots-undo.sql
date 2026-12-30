-- GOAL-SIM 3, taken back (20270223031000): the table with what's in it, its function, its nightly job, and its line in
-- Download my data. Turn VITE_GOAL_SIMULATOR_3 off and let that build go live first. A second run changes nothing.
begin;
do $$
declare
  def text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  line text := chr(10) || '      (''goal_snapshots'',        ''user_id = $1''),           -- GOAL-SIM 3';
begin
  if to_regprocedure('public.my_coach_sums(uuid)') is not null then
    raise exception 'GOAL-SIM 3 undo: the coach still reads this table. Run coach-sums-undo.sql first';
  end if;
  if position(line in def) > 0 then execute replace(def, line, ''); end if;
  if pg_get_functiondef('public.export_my_data()'::regprocedure) like '%goal_snapshots%' then
    raise exception 'GOAL-SIM 3 undo: export_my_data still names goal_snapshots; take that line out by hand first';
  end if;
  perform cron.unschedule(jobname) from cron.job where jobname = 'wmt-goal-snapshots';
end $$;
delete from private.job_expectations where job = 'wmt-goal-snapshots';
delete from private.job_runs where job = 'wmt-goal-snapshots';
drop function if exists private.goal_snapshots_nightly();
drop function if exists public.keep_goal_snapshots(uuid, jsonb);
drop table if exists public.goal_snapshots;
do $$ begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    delete from supabase_migrations.schema_migrations where version = '20270223031000';
  end if;
end $$;
commit;
