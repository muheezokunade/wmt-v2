-- AUD2-07b (re-audit, #27, 18 Dec): Muheez approved switching the nightly clean-up from count-only to deleting,
-- for job-log entries older than 30 days only, never member data.
--
-- A-06 (20270221400000) and AUD-08 (20270221457000) were scheduled count-only. Switching them on as they were
-- would also have deleted members' notifications (30 days) and blanked payment webhook payloads (90 days), and
-- cut job logs at 14 and 7 days. So:
-- - A-06's deleting mode now removes job receipts (private.job_runs) only, finished more than 30 days ago.
--   Notifications and webhook payloads are only touched when p_member_data is true, which nothing schedules;
--   turning that on needs Muheez's own yes and a new change.
-- - AUD-08 removes pg_cron run history that ended more than 30 days ago (was 7). Running jobs are never touched.
-- - Both nightly jobs are rescheduled to delete.

drop function private.a06_nightly(boolean);
drop function private.a06_prune(boolean);

create function private.a06_prune(p_apply boolean default false, p_member_data boolean default false)
returns bigint language plpgsql security definer set search_path=''
as $$
declare
  n_ids uuid[] := '{}';
  w_ids uuid[] := '{}';
  j_ids bigint[];
  n bigint := 0;
  w bigint := 0;
  j bigint;
begin
  if not pg_try_advisory_xact_lock(335,6) then
    raise exception 'A-06 already running' using errcode='55P03';
  end if;
  if p_member_data is true then
    n_ids := array(select id from public.notifications
      where created_at < now()-interval '30 days' and email_status <> 'queued'
        and push_status not in ('queued','sending') order by created_at,id limit 10000);
    w_ids := array(select id from public.webhook_events
      where processed_at < now()-interval '90 days' and retry_after is null and payload <> '{}'::jsonb
      order by processed_at,id limit 10000);
  end if;
  j_ids := array(select id from private.job_runs where finished_at < now()-interval '30 days'
    order by finished_at,id limit 20000);
  if p_apply is not true then
    return cardinality(n_ids)+cardinality(w_ids)+cardinality(j_ids);
  end if;

  -- Recheck eligibility after any concurrent status changes.
  if p_member_data is true then
    delete from public.notifications where id=any(n_ids) and created_at < now()-interval '30 days'
      and email_status <> 'queued' and push_status not in ('queued','sending');
    get diagnostics n = row_count;
    update public.webhook_events set payload='{}'::jsonb where id=any(w_ids)
      and processed_at < now()-interval '90 days' and retry_after is null and payload <> '{}'::jsonb;
    get diagnostics w = row_count;
  end if;
  delete from private.job_runs where id=any(j_ids) and finished_at < now()-interval '30 days';
  get diagnostics j = row_count;
  return n+w+j;
end
$$;

create function private.a06_nightly(p_apply boolean default false, p_member_data boolean default false)
returns void language plpgsql security definer set search_path='' set lock_timeout='3s'
as $$
declare
  started timestamptz := clock_timestamp();
  affected bigint;
begin
  affected := private.a06_prune(p_apply, p_member_data);
  perform public.record_job_run('wmt-a06-prune',started,true,null,affected);
exception when others then
  perform public.record_job_run('wmt-a06-prune',started,false,sqlstate,null);
end
$$;
revoke execute on function private.a06_prune(boolean,boolean), private.a06_nightly(boolean,boolean)
  from public,anon,authenticated,service_role;

create or replace function private.aud08_purge_cron_history(p_apply boolean default false)
returns bigint language plpgsql security definer set search_path = ''
as $$
declare
  v_ids bigint[];
  v_n bigint;
begin
  if not pg_try_advisory_xact_lock(335, 8) then
    raise exception 'AUD-08 already running' using errcode = '55P03';
  end if;
  v_ids := array(select runid from cron.job_run_details
                  where end_time < now() - interval '30 days'
                  order by runid limit 50000);
  if p_apply is not true then
    return cardinality(v_ids);
  end if;
  delete from cron.job_run_details where runid = any(v_ids) and end_time < now() - interval '30 days';
  get diagnostics v_n = row_count;
  return v_n;
end
$$;

-- Same job names, so these replace the count-only commands.
select cron.schedule('wmt-a06-prune','25 4 * * *','select private.a06_nightly(true);');
select cron.schedule('wmt-aud08-cron-history', '35 4 * * *', 'select private.aud08_nightly(true);');
