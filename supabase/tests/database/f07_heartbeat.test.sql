-- F-07: fail-closed health decisions using an injected clock on disposable PostgreSQL.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=extensions,public;
select plan(5);
create function pg_temp.heartbeat_case(p_case text) returns text language plpgsql as $$
declare v_state text; v_at timestamptz := '2099-01-01 00:10:00+00';
begin
  if to_regprocedure('private.job_health(timestamp with time zone)') is null then return null; end if;
  execute 'insert into private.job_expectations(job,max_age) values ($1,$2)' using 'qa_'||p_case, interval '5 minutes';
  if p_case = 'ok' then
    execute 'insert into private.job_runs(job,started_at,finished_at,ok) values ($1,$2,$2,true)' using 'qa_'||p_case,v_at-interval '4 minutes';
  elsif p_case = 'late' then
    execute 'insert into private.job_runs(job,started_at,finished_at,ok) values ($1,$2,$2,true)' using 'qa_'||p_case,v_at-interval '6 minutes';
  elsif p_case = 'failing' then
    execute 'insert into private.job_runs(job,started_at,finished_at,ok) values ($1,$2,$2,true),($1,$3,$3,false),($1,$4,$4,false)' using 'qa_'||p_case,v_at-interval '4 minutes',v_at-interval '3 minutes',v_at-interval '2 minutes';
  end if;
  execute 'select state from private.job_health($1) where job=$2' into v_state using v_at,'qa_'||p_case;
  return coalesce(v_state,'ok');
end $$;
select is(pg_temp.heartbeat_case('missing'),'missing','F-07: a job with no heartbeat is unhealthy');
select is(pg_temp.heartbeat_case('ok'),'ok','F-07: a recent successful heartbeat is healthy');
select is(pg_temp.heartbeat_case('late'),'late','F-07: an overdue last success is unhealthy');
select is(pg_temp.heartbeat_case('failing'),'failing','F-07: two recent failures are unhealthy despite a recent success');
select ok(coalesce((select not has_function_privilege('anon',oid,'EXECUTE') and has_function_privilege('service_role',oid,'EXECUTE')
  from pg_proc where oid=to_regprocedure('public.read_job_health()')),false),
  'F-07: the heartbeat RPC is not executable by anonymous clients');
select * from finish();
rollback;
