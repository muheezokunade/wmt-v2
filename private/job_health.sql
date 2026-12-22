-- private.job_health(p_at timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221101000_f07_heartbeat.sql
--   20270221270000_f07_first_run_grace.sql

CREATE OR REPLACE FUNCTION private.job_health(p_at timestamp with time zone)
 RETURNS TABLE(job text, state text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with checks as (
    select e.job,e.expected_since,last_success.finished_at,coalesce(recent.fail_count=2,false) as failing,
      case when e.calendar_hour is null then p_at-e.max_age else due.last_due end as oldest_success
    from private.job_expectations e
    left join lateral (
      select r.finished_at from private.job_runs r
      where r.job=e.job and r.ok and r.finished_at<=p_at
      order by r.finished_at desc limit 1
    ) last_success on true
    left join lateral (
      select count(*) filter (where not b.ok) as fail_count
      from (select r.ok from private.job_runs r where r.job=e.job and r.finished_at<=p_at
            order by r.finished_at desc,r.id desc limit 2) b
    ) recent on true
    left join lateral (
      select max((v.day+e.calendar_hour) at time zone 'UTC') as last_due
      from (select (p_at at time zone 'UTC')::date - i as day from generate_series(0,7) i) v
      where e.calendar_hour is not null and extract(isodow from v.day)=any(e.calendar_iso_days)
        and ((v.day+e.calendar_hour) at time zone 'UTC')<=p_at-e.max_age
    ) due on true
  )
  select c.job, case when c.failing then 'failing' when c.finished_at is null then 'missing' else 'late' end
  from checks c
  where c.failing
     or (c.finished_at is null and c.oldest_success>=c.expected_since)
     or c.finished_at<c.oldest_success
  order by c.job;
$function$;
