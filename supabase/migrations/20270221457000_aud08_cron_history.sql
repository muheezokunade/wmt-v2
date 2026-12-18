-- AUD-08 (re-audit, #27, 17 Dec): pg_cron writes a row to cron.job_run_details for every run of every job
-- (several jobs run every minute), and nothing ever removed them. One bounded pass a night trims runs
-- that ended more than 7 days ago. Running jobs (no end_time) are never touched.
-- As A-06 (20270221400000): it is scheduled in count-only mode. Deleting starts only once Muheez approves
-- it for that environment and the database owner switches the job's command (docs/runbooks/a06-database.md).

create function private.aud08_purge_cron_history(p_apply boolean default false)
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
                  where end_time < now() - interval '7 days'
                  order by runid limit 50000);
  if p_apply is not true then
    return cardinality(v_ids);
  end if;
  delete from cron.job_run_details where runid = any(v_ids) and end_time < now() - interval '7 days';
  get diagnostics v_n = row_count;
  return v_n;
end
$$;

insert into private.job_expectations (job, max_age, calendar_hour, calendar_iso_days)
values ('wmt-aud08-cron-history', interval '1 hour', '04:35', array[1,2,3,4,5,6,7]::smallint[]);

create function private.aud08_nightly(p_apply boolean default false)
returns void language plpgsql security definer set search_path = '' set lock_timeout = '3s'
as $$
declare
  v_started timestamptz := clock_timestamp();
  v_affected bigint;
begin
  v_affected := private.aud08_purge_cron_history(p_apply);
  perform public.record_job_run('wmt-aud08-cron-history', v_started, true, null, v_affected);
exception when others then
  perform public.record_job_run('wmt-aud08-cron-history', v_started, false, sqlstate, null);
end
$$;
revoke execute on function private.aud08_purge_cron_history(boolean), private.aud08_nightly(boolean)
  from public, anon, authenticated, service_role;

-- Count-only until Muheez approves deleting for the environment.
select cron.schedule('wmt-aud08-cron-history', '35 4 * * *', 'select private.aud08_nightly(false);');
