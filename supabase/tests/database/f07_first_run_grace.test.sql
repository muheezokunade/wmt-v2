-- F-07 (#260): a job is missing only once a run has been due since it was set up.
-- Injected clock on disposable PostgreSQL. Before the fix, the new daily and 5-minute jobs (cases 1
-- and 4) come back "missing", as the staging check did on 13 Dec, and there is no start time.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=extensions,public;
select plan(7);

-- State of one fresh job at p_at. p_run (optional) is one successful run.
create function pg_temp.grace(p_job text,p_max_age interval,p_hour time,p_since timestamptz,p_at timestamptz,p_run timestamptz default null)
returns text language plpgsql as $$
declare v_state text;
begin
  -- Before the fix there is no start time to set; the case still runs, so the old verdict shows.
  if exists (select 1 from information_schema.columns
             where table_schema='private' and table_name='job_expectations' and column_name='expected_since') then
    execute 'insert into private.job_expectations(job,max_age,calendar_hour,calendar_iso_days,expected_since) values ($1,$2,$3,$4,$5)'
      using p_job,p_max_age,p_hour,case when p_hour is null then null else array[1,2,3,4,5,6,7]::smallint[] end,p_since;
  else
    insert into private.job_expectations(job,max_age,calendar_hour,calendar_iso_days)
      values (p_job,p_max_age,p_hour,case when p_hour is null then null else array[1,2,3,4,5,6,7]::smallint[] end);
  end if;
  if p_run is not null then
    insert into private.job_runs(job,started_at,finished_at,ok) values (p_job,p_run,p_run,true);
  end if;
  select h.state into v_state from private.job_health(p_at) h where h.job=p_job;
  return coalesce(v_state,'ok');
end $$;

-- Today on staging: daily at 00:20, set up at 02:03, checked at 14:20 the same day.
select is(pg_temp.grace('qa_daily_new','1 hour','00:20','2099-01-07 02:03+00','2099-01-07 14:20+00'),'ok',
  'F-07: a daily job set up after its last due time is not missing before its first run');
select is(pg_temp.grace('qa_daily_skipped','1 hour','00:20','2099-01-07 02:03+00','2099-01-08 01:30+00'),'missing',
  'F-07: the same daily job is missing once its first due time has passed with no run');
select is(pg_temp.grace('qa_daily_ran','1 hour','00:20','2099-01-07 02:03+00','2099-01-08 01:30+00','2099-01-08 00:20:05+00'),'ok',
  'F-07: the daily job is healthy after its first run');
select is(pg_temp.grace('qa_every_5_new','5 minutes',null,'2099-01-07 14:18+00','2099-01-07 14:20+00'),'ok',
  'F-07: a 5-minute job is not missing within 5 minutes of being set up');
select is(pg_temp.grace('qa_every_5_never','5 minutes',null,'2099-01-07 14:00+00','2099-01-07 14:20+00'),'missing',
  'F-07: a 5-minute job that never ran is missing after 5 minutes');
select is(pg_temp.grace('qa_every_5_stopped','5 minutes',null,'2099-01-07 14:18+00','2099-01-07 14:20+00','2099-01-07 13:00+00'),'late',
  'F-07: a job that ran and then stopped is still late, even right after setup');
select ok(exists(select 1 from information_schema.columns where table_schema='private' and table_name='job_expectations'
  and column_name='expected_since' and is_nullable='NO'),
  'F-07: every expectation has a start time');

select * from finish();
rollback;
