-- F-07 beta foundations. This migration records local cron completion/failure;
-- it does not configure UptimeRobot, send alerts, or access any external service.
create table private.job_expectations (
  job text primary key check (job ~ '^[a-z0-9_-]{1,64}$'),
  max_age interval not null check (max_age > interval '0'),
  calendar_hour time,
  calendar_iso_days smallint[],
  check ((calendar_hour is null) = (calendar_iso_days is null))
);
create table private.job_runs (
  id bigint generated always as identity primary key,
  job text not null references private.job_expectations(job),
  started_at timestamptz not null,
  finished_at timestamptz not null check (finished_at >= started_at),
  ok boolean not null,
  error_code text,
  processed_rows bigint check (processed_rows is null or processed_rows>=0),
  check (error_code is null or (not ok and error_code ~ '^[0-9A-Z_]{1,32}
);
create index job_runs_by_job on private.job_runs(job,finished_at desc,id desc);
create index job_runs_success_by_job on private.job_runs(job,finished_at desc) where ok;
revoke all on private.job_expectations,private.job_runs from public,anon,authenticated;

create function private.job_health(p_at timestamptz)
returns table(job text,state text)
language sql stable security definer set search_path=''
as $$
  with checks as (
    select e.job,last_success.finished_at,coalesce(recent.fail_count=2,false) as failing,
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
  where c.failing or c.finished_at is null or c.finished_at<c.oldest_success
  order by c.job;
$$;

-- Only the existing scheduled-worker service boundary may emit a receipt.
create function public.record_job_run(p_job text,p_started_at timestamptz,p_ok boolean,p_error_code text default null,p_processed_rows bigint default null)
returns void language sql security definer set search_path=''
as $$
  insert into private.job_runs(job,started_at,finished_at,ok,error_code,processed_rows)
    values (p_job,p_started_at,clock_timestamp(),p_ok,
      case when p_ok then null else coalesce(p_error_code,'FAILED') end,p_processed_rows);
$$;

-- A caller receives only stable job names and categorical status, never raw errors or PII.
create function public.read_job_health()
returns table(job text,state text) language sql stable security definer set search_path=''
as $$ select * from private.job_health(now()); $$;

-- No caller-controlled SQL or function name. This wrapper is callable only by cron's
-- database owner, and each branch invokes one fixed pre-existing job.
create function private.run_job(p_job text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_started timestamptz := clock_timestamp(); v_error text;
begin
  case p_job
    when 'wmt-close-due-days' then perform private.close_due_days();
    when 'wmt-queue-notifications' then perform private.queue_due_notifications();
    when 'wmt-expire-extension-requests' then perform private.expire_extension_requests();
    when 'wmt-trial-payments' then perform private.trial_payments();
    when 'wmt-block-lapsed-memberships' then perform private.block_lapsed_memberships();
    when 'wmt-renewal-reminders' then perform private.renewal_reminders();
    when 'wmt-expire-pardons' then perform private.expire_pardons();
    when 'queue-learn-milestones' then perform private.queue_learn_milestones();
    when 'wmt-end-cancelled-memberships' then perform private.end_cancelled_memberships();
    when 'wmt-family-prompts' then perform private.post_family_prompts();
    else raise exception 'Unknown cron job' using errcode='22023';
  end case;
  perform public.record_job_run(p_job,v_started,true);
exception when others then
  get stacked diagnostics v_error = returned_sqlstate;
  perform public.record_job_run(p_job,v_started,false,v_error);
end;
$$;

revoke execute on function private.job_health(timestamptz),private.run_job(text),
  public.record_job_run(text,timestamptz,boolean,text,bigint),public.read_job_health() from public,anon,authenticated;
grant execute on function public.record_job_run(text,timestamptz,boolean,text,bigint),public.read_job_health() to service_role;

insert into private.job_expectations(job,max_age) values
  ('wmt-close-due-days',interval '20 minutes'),
  ('wmt-queue-notifications',interval '20 minutes'),
  ('wmt-expire-extension-requests',interval '15 minutes'),
  ('wmt-trial-payments',interval '65 minutes'),
  ('wmt-block-lapsed-memberships',interval '65 minutes'),
  ('wmt-renewal-reminders',interval '65 minutes'),
  ('wmt-expire-pardons',interval '65 minutes'),
  ('queue-learn-milestones',interval '65 minutes'),
  ('notify_sender',interval '5 minutes'),
  ('payments_pending_sweep',interval '2 minutes'),
  ('payments_webhook_retries',interval '5 minutes'),
  ('payments_renewals',interval '5 minutes');
insert into private.job_expectations(job,max_age,calendar_hour,calendar_iso_days) values
  ('wmt-end-cancelled-memberships',interval '1 hour','00:20',array[1,2,3,4,5,6,7]::smallint[]),
  ('payments_reconcile',interval '1 hour','00:30',array[1,2,3,4,5,6,7]::smallint[]),
  ('wmt-family-prompts',interval '1 hour','07:00',array[1,4]::smallint[]);

-- Preserve every existing schedule and replace only its command. These definitions are
-- exercised in isolated CI, and not applied to shared staging by the builder.
select cron.schedule('wmt-close-due-days','*/15 * * * *', $$select private.run_job('wmt-close-due-days');$$);
select cron.schedule('wmt-queue-notifications','5,20,35,50 * * * *', $$select private.run_job('wmt-queue-notifications');$$);
select cron.schedule('wmt-expire-extension-requests','*/10 * * * *', $$select private.run_job('wmt-expire-extension-requests');$$);
select cron.schedule('wmt-trial-payments','10 * * * *', $$select private.run_job('wmt-trial-payments');$$);
select cron.schedule('wmt-block-lapsed-memberships','10 * * * *', $$select private.run_job('wmt-block-lapsed-memberships');$$);
select cron.schedule('wmt-renewal-reminders','40 * * * *', $$select private.run_job('wmt-renewal-reminders');$$);
select cron.schedule('wmt-expire-pardons','20 * * * *', $$select private.run_job('wmt-expire-pardons');$$);
select cron.schedule('queue-learn-milestones','12 * * * *', $$select private.run_job('queue-learn-milestones');$$);
select cron.schedule('wmt-end-cancelled-memberships','20 0 * * *', $$select private.run_job('wmt-end-cancelled-memberships');$$);
select cron.schedule('wmt-family-prompts','0 7 * * 1,4', $$select private.run_job('wmt-family-prompts');$$);
))
);
create index job_runs_by_job on private.job_runs(job,finished_at desc,id desc);
create index job_runs_success_by_job on private.job_runs(job,finished_at desc) where ok;
revoke all on private.job_expectations,private.job_runs from public,anon,authenticated;

create function private.job_health(p_at timestamptz)
returns table(job text,state text)
language sql stable security definer set search_path=''
as $$
  with checks as (
    select e.job,last_success.finished_at,coalesce(recent.fail_count=2,false) as failing,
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
  where c.failing or c.finished_at is null or c.finished_at<c.oldest_success
  order by c.job;
$$;

-- Only the existing scheduled-worker service boundary may emit a receipt.
create function public.record_job_run(p_job text,p_started_at timestamptz,p_ok boolean,p_error_code text default null,p_processed_rows bigint default null)
returns void language sql security definer set search_path=''
as $$
  insert into private.job_runs(job,started_at,finished_at,ok,error_code,processed_rows)
    values (p_job,p_started_at,clock_timestamp(),p_ok,
      case when p_ok then null else coalesce(p_error_code,'FAILED') end,p_processed_rows);
$$;

-- A caller receives only stable job names and categorical status, never raw errors or PII.
create function public.read_job_health()
returns table(job text,state text) language sql stable security definer set search_path=''
as $$ select * from private.job_health(now()); $$;

-- No caller-controlled SQL or function name. This wrapper is callable only by cron's
-- database owner, and each branch invokes one fixed pre-existing job.
create function private.run_job(p_job text)
returns void language plpgsql security definer set search_path=''
as $$
declare v_started timestamptz := clock_timestamp(); v_error text;
begin
  case p_job
    when 'wmt-close-due-days' then perform private.close_due_days();
    when 'wmt-queue-notifications' then perform private.queue_due_notifications();
    when 'wmt-expire-extension-requests' then perform private.expire_extension_requests();
    when 'wmt-trial-payments' then perform private.trial_payments();
    when 'wmt-block-lapsed-memberships' then perform private.block_lapsed_memberships();
    when 'wmt-renewal-reminders' then perform private.renewal_reminders();
    when 'wmt-expire-pardons' then perform private.expire_pardons();
    when 'queue-learn-milestones' then perform private.queue_learn_milestones();
    when 'wmt-end-cancelled-memberships' then perform private.end_cancelled_memberships();
    when 'wmt-family-prompts' then perform private.post_family_prompts();
    else raise exception 'Unknown cron job' using errcode='22023';
  end case;
  perform public.record_job_run(p_job,v_started,true);
exception when others then
  get stacked diagnostics v_error = returned_sqlstate;
  perform public.record_job_run(p_job,v_started,false,v_error);
end;
$$;

revoke execute on function private.job_health(timestamptz),private.run_job(text),
  public.record_job_run(text,timestamptz,boolean,text,bigint),public.read_job_health() from public,anon,authenticated;
grant execute on function public.record_job_run(text,timestamptz,boolean,text,bigint),public.read_job_health() to service_role;

insert into private.job_expectations(job,max_age) values
  ('wmt-close-due-days',interval '20 minutes'),
  ('wmt-queue-notifications',interval '20 minutes'),
  ('wmt-expire-extension-requests',interval '15 minutes'),
  ('wmt-trial-payments',interval '65 minutes'),
  ('wmt-block-lapsed-memberships',interval '65 minutes'),
  ('wmt-renewal-reminders',interval '65 minutes'),
  ('wmt-expire-pardons',interval '65 minutes'),
  ('queue-learn-milestones',interval '65 minutes'),
  ('notify_sender',interval '5 minutes'),
  ('payments_pending_sweep',interval '2 minutes'),
  ('payments_webhook_retries',interval '5 minutes'),
  ('payments_renewals',interval '5 minutes');
insert into private.job_expectations(job,max_age,calendar_hour,calendar_iso_days) values
  ('wmt-end-cancelled-memberships',interval '1 hour','00:20',array[1,2,3,4,5,6,7]::smallint[]),
  ('payments_reconcile',interval '1 hour','00:30',array[1,2,3,4,5,6,7]::smallint[]),
  ('wmt-family-prompts',interval '1 hour','07:00',array[1,4]::smallint[]);

-- Preserve every existing schedule and replace only its command. These definitions are
-- exercised in isolated CI, and not applied to shared staging by the builder.
select cron.schedule('wmt-close-due-days','*/15 * * * *', $$select private.run_job('wmt-close-due-days');$$);
select cron.schedule('wmt-queue-notifications','5,20,35,50 * * * *', $$select private.run_job('wmt-queue-notifications');$$);
select cron.schedule('wmt-expire-extension-requests','*/10 * * * *', $$select private.run_job('wmt-expire-extension-requests');$$);
select cron.schedule('wmt-trial-payments','10 * * * *', $$select private.run_job('wmt-trial-payments');$$);
select cron.schedule('wmt-block-lapsed-memberships','10 * * * *', $$select private.run_job('wmt-block-lapsed-memberships');$$);
select cron.schedule('wmt-renewal-reminders','40 * * * *', $$select private.run_job('wmt-renewal-reminders');$$);
select cron.schedule('wmt-expire-pardons','20 * * * *', $$select private.run_job('wmt-expire-pardons');$$);
select cron.schedule('queue-learn-milestones','12 * * * *', $$select private.run_job('queue-learn-milestones');$$);
select cron.schedule('wmt-end-cancelled-memberships','20 0 * * *', $$select private.run_job('wmt-end-cancelled-memberships');$$);
select cron.schedule('wmt-family-prompts','0 7 * * 1,4', $$select private.run_job('wmt-family-prompts');$$);
