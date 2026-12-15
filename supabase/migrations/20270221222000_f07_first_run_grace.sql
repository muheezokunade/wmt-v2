-- F-07 (#260): a job is "missing" only once it has had a chance to run.
-- The 10-minute health check (job-health.yml) went red on staging right after #339 merged:
-- wmt-end-cancelled-memberships runs daily at 00:20 UTC, the heartbeat migration reached staging
-- at 02:03 UTC, so there was no run to record yet and job_health called it missing. That would
-- page every 10 minutes until the first run, and again for every job added later.
--
-- Each expectation now records when it started. A job with no successful run is missing only once
-- a run has been due since then: for an interval job, max_age after it started; for a calendar job,
-- its first due time (plus max_age) after it started. "late" and "failing" are unchanged, so a job
-- that ran once and then stopped still alerts, and one that never runs alerts after its first due time.
alter table private.job_expectations add column expected_since timestamptz not null default now();

create or replace function private.job_health(p_at timestamptz)
returns table(job text,state text)
language sql stable security definer set search_path=''
as $$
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
$$;
