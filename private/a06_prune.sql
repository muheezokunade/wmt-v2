-- private.a06_prune(p_apply boolean, p_member_data boolean)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221400000_a06_prune.sql
--   20270221600000_aud2_07b_cleanup_deletes.sql

CREATE OR REPLACE FUNCTION private.a06_prune(p_apply boolean DEFAULT false, p_member_data boolean DEFAULT false)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
