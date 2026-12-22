-- private.close_due_days(p_max_days integer)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261209090000_day_engine.sql
--   20270221250000_f03_day_close.sql

CREATE OR REPLACE FUNCTION private.close_due_days(p_max_days integer DEFAULT 60)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now timestamptz:=private.rules_now();
  v_report jsonb;
  v_seen integer;
  v_deadline timestamptz:=clock_timestamp()+interval '45 seconds';
  v_remaining integer:=200;
  v_discover integer:=200;
  v_closed integer:=0;
begin
  if not pg_try_advisory_xact_lock(hashtext('wmt.close_due_days')) then return 0; end if;
  -- A soft deadline: finish the current item, but stop admitting new work.
  while v_remaining>0 and clock_timestamp()<v_deadline loop
    if v_discover>0 then
      v_discover:=v_discover-private.enqueue_day_closes(v_now,p_max_days,v_discover);
    end if;
    exit when clock_timestamp()>=v_deadline;
    v_report:=private.process_day_close_batch(v_now,v_remaining,null,v_deadline);
    v_seen:=(v_report->>'closed')::integer+(v_report->>'failed')::integer+(v_report->>'skipped')::integer;
    v_closed:=v_closed+(v_report->>'closed')::integer;
    exit when v_seen=0;
    v_remaining:=v_remaining-v_seen;
  end loop;
  perform private.prune_day_close_queue(1000);
  return v_closed;
end $function$;
