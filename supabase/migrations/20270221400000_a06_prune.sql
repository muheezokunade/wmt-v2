-- A-06 #335. One bounded pass per night. Keep outstanding deliveries,
-- payment replay keys, unprocessed events, retries and the entire audit log.
create index notifications_prune_due on public.notifications(created_at,id)
  where email_status <> 'queued' and push_status not in ('queued','sending');
create index webhook_payload_prune_due on public.webhook_events(processed_at,id)
  where retry_after is null and payload <> '{}'::jsonb;
create index job_runs_prune_due on private.job_runs(finished_at,id);

create function private.a06_prune(p_apply boolean default false)
returns bigint language plpgsql security definer set search_path=''
as $$
declare
  n_ids uuid[];
  w_ids uuid[];
  j_ids bigint[];
  n bigint;
  w bigint;
  j bigint;
begin
  if not pg_try_advisory_xact_lock(335,6) then
    raise exception 'A-06 already running' using errcode='55P03';
  end if;
  n_ids := array(select id from public.notifications
    where created_at < now()-interval '30 days' and email_status <> 'queued'
      and push_status not in ('queued','sending') order by created_at,id limit 10000);
  w_ids := array(select id from public.webhook_events
    where processed_at < now()-interval '90 days' and retry_after is null and payload <> '{}'::jsonb
    order by processed_at,id limit 10000);
  j_ids := array(select id from private.job_runs where finished_at < now()-interval '14 days'
    order by finished_at,id limit 20000);
  if p_apply is not true then
    return cardinality(n_ids)+cardinality(w_ids)+cardinality(j_ids);
  end if;

  -- Recheck eligibility after any concurrent status changes.
  delete from public.notifications where id=any(n_ids) and created_at < now()-interval '30 days'
    and email_status <> 'queued' and push_status not in ('queued','sending');
  get diagnostics n = row_count;
  update public.webhook_events set payload='{}'::jsonb where id=any(w_ids)
    and processed_at < now()-interval '90 days' and retry_after is null and payload <> '{}'::jsonb;
  get diagnostics w = row_count;
  delete from private.job_runs where id=any(j_ids) and finished_at < now()-interval '14 days';
  get diagnostics j = row_count;
  return n+w+j;
end
$$;

insert into private.job_expectations(job,max_age,calendar_hour,calendar_iso_days)
values('wmt-a06-prune',interval '1 hour','04:25',array[1,2,3,4,5,6,7]::smallint[]);

create function private.a06_nightly(p_apply boolean default false)
returns void language plpgsql security definer set search_path='' set lock_timeout='3s'
as $$
declare
  started timestamptz := clock_timestamp();
  affected bigint;
begin
  affected := private.a06_prune(p_apply);
  perform public.record_job_run('wmt-a06-prune',started,true,null,affected);
exception when others then
  perform public.record_job_run('wmt-a06-prune',started,false,sqlstate,null);
end
$$;
revoke execute on function private.a06_prune(boolean), private.a06_nightly(boolean)
  from public,anon,authenticated,service_role;

-- The command preserves dry-run mode when cron jobs are restored from a dump.
select cron.schedule('wmt-a06-prune','25 4 * * *','select private.a06_nightly(false);');
