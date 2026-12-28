-- private.park_space(p_space uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222270000_close_group.sql
--   20270222940000_fee_deadline.sql

CREATE OR REPLACE FUNCTION private.park_space(p_space uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_park constant interval := interval '876000 hours';
  v_report jsonb;
begin
  -- Days that are already over are closed first, as they would have been a minute later.
  for i in 1 .. 100 loop
    perform private.enqueue_day_closes(private.rules_now(), 60, 500, p_space);
    v_report := private.process_day_close_batch(private.rules_now(), 500, p_space);
    exit when (v_report ->> 'closed')::int + (v_report ->> 'failed')::int + (v_report ->> 'skipped')::int = 0;
  end loop;
  update public.subscriptions set trial_ends_at = trial_ends_at + c_park, next_charge_at = next_charge_at + c_park, grace_ends_at = grace_ends_at + c_park, unpaid_since = unpaid_since + c_park
   where space_id = p_space and status not in ('ended', 'blocked');
  update public.membership_exits set access_until = access_until + c_park where space_id = p_space and ended_at is null;
  update public.extension_requests set deadline = deadline + c_park where space_id = p_space and status = 'pending';
  update public.pardon_requests set created_at = created_at + c_park where space_id = p_space and status = 'open';
  -- Any that couldn't be closed are found again when it opens.
  delete from private.day_close_queue where space_id = p_space and status in ('pending', 'retry');
  update public.spaces set status = 'suspended', paused_at = private.rules_now() where id = p_space;
end;
$function$;
