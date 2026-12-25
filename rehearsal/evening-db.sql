-- EVENING: the database during the run. Statements are as Postgres keeps them (with $1, $2 for values), so no member's data.
\pset footer off
\echo '### Each function the app called, by name (pg_stat_statements: calls, mean, 95th estimate as mean + 2 sd, slowest)'
select substring(query from '"public"\."(\w+)"') as function, sum(calls) as calls,
       round((sum(total_exec_time) / nullif(sum(calls), 0))::numeric, 1) as mean_ms,
       round(max(mean_exec_time + 2 * stddev_exec_time)::numeric, 1) as p95_ms, round(max(max_exec_time)::numeric, 1) as max_ms
  from pg_stat_statements where query ~ '"public"\."\w+"' and calls > 0
 group by 1 order by sum(total_exec_time) desc limit 15;
\echo '### The slowest statements during the run (pg_stat_statements, top 15 by slowest single run)'
select calls, round(mean_exec_time::numeric, 1) as mean_ms, round(max_exec_time::numeric, 1) as max_ms,
       left(regexp_replace(query, '\s+', ' ', 'g'), 110) as statement
  from pg_stat_statements
 where query !~* '^(begin|commit|set |select pg_stat|show |reset |listen|select set_config)' and calls > 0
 order by max_exec_time desc limit 15;
\echo '### The most time in all (top 10 by total)'
select calls, round(total_exec_time::numeric) as total_ms, round(mean_exec_time::numeric, 1) as mean_ms,
       left(regexp_replace(query, '\s+', ' ', 'g'), 110) as statement
  from pg_stat_statements where calls > 0 order by total_exec_time desc limit 10;
\echo '### What pg_cron ran by itself during the run'
select j.jobname, count(*) as runs, round(avg(extract(epoch from d.end_time - d.start_time) * 1000)) as mean_ms,
       round(max(extract(epoch from d.end_time - d.start_time) * 1000)) as max_ms, count(*) filter (where d.status <> 'succeeded') as failed
  from cron.job_run_details d join cron.job j on j.jobid = d.jobid
 where d.start_time > now() - make_interval(mins => :minutes + 5)
 group by j.jobname order by runs desc;
