-- private.process_day_close_batch(p_at timestamp with time zone, p_limit integer, p_space uuid, p_deadline timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221250000_f03_day_close.sql

CREATE OR REPLACE FUNCTION private.process_day_close_batch(p_at timestamp with time zone, p_limit integer, p_space uuid DEFAULT NULL::uuid, p_deadline timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_space uuid := p_space;
  v_started timestamptz := clock_timestamp();
  v_error text;
  v_done integer := 0;
  v_failed integer := 0;
  v_skipped integer := 0;
  r private.day_close_queue%rowtype;
  v_active boolean;
  v_dead bigint;
begin
  if p_at is null or p_limit not between 1 and 500 or p_limit is null then
    raise exception 'Invalid day close batch bounds' using errcode='22023';
  end if;
  if v_space is null then
    select q.space_id into v_space from private.day_close_queue q
    where q.status in ('pending','retry') and q.lock_due<=p_at and q.retry_at<=p_at
      and not exists (select from private.day_close_queue prev where prev.space_id=q.space_id
        and prev.user_id=q.user_id and prev.day<q.day and prev.status in ('pending','retry'))
    order by q.lock_due,q.space_id,q.user_id,q.day limit 1;
  end if;
  for r in
    select q.* from private.day_close_queue q
    where q.space_id=v_space and q.status in ('pending','retry') and q.lock_due<=p_at and q.retry_at<=p_at
      and not exists (select from private.day_close_queue prev where prev.space_id=q.space_id
        and prev.user_id=q.user_id and prev.day<q.day and prev.status in ('pending','retry'))
    order by q.lock_due,q.user_id,q.day limit p_limit for update of q skip locked
  loop
    exit when p_deadline is not null and clock_timestamp()>=p_deadline;
    begin
      select exists(select from public.memberships m join public.spaces s on s.id=m.space_id and s.status='active'
                    where m.space_id=r.space_id and m.user_id=r.user_id and m.status='active') into v_active;
      if v_active and not exists(select from public.day_results d
            where d.space_id=r.space_id and d.user_id=r.user_id and d.day=r.day) then
        perform private.close_member_day(r.space_id,r.user_id,r.day);
      end if;
      update private.day_close_queue set status='done',attempts=attempts+1,last_error=null,finished_at=clock_timestamp()
      where space_id=r.space_id and user_id=r.user_id and day=r.day;
      if v_active then v_done:=v_done+1; else v_skipped:=v_skipped+1; end if;
    exception when others then
      get stacked diagnostics v_error=returned_sqlstate;
      update private.day_close_queue set status=case when attempts+1>=5 then 'dead' else 'retry' end,
        attempts=attempts+1,last_error=v_error,retry_at=p_at+interval '1 minute',
        finished_at=case when attempts+1>=5 then clock_timestamp() end
      where space_id=r.space_id and user_id=r.user_id and day=r.day;
      v_failed:=v_failed+1;
    end;
  end loop;
  select count(*) into v_dead from private.day_close_queue q where q.status='dead';
  perform public.record_job_run('wmt-close-due-days',v_started,v_failed=0 and v_dead=0,
    case when v_failed>0 then 'BATCH_FAILED' when v_dead>0 then 'DEAD_PENDING_REVIEW' end,v_done);
  return jsonb_build_object('closed',v_done,'failed',v_failed,'skipped',v_skipped,'dead',v_dead);
end $function$;
