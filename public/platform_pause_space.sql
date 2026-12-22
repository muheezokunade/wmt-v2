-- public.platform_pause_space(p_space uuid, p_reason text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221540000_mt05_platform_console.sql

CREATE OR REPLACE FUNCTION public.platform_pause_space(p_space uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.spaces := private.platform_space(p_space, p_reason);
  c_park constant interval := interval '876000 hours';
  v_report jsonb;
begin
  if s.status <> 'active' then raise exception 'not_open' using errcode = 'P0001'; end if;
  -- Days that are already over are closed first, as they would have been a minute later.
  for i in 1 .. 100 loop
    perform private.enqueue_day_closes(private.rules_now(), 60, 500, p_space);
    v_report := private.process_day_close_batch(private.rules_now(), 500, p_space);
    exit when (v_report ->> 'closed')::int + (v_report ->> 'failed')::int + (v_report ->> 'skipped')::int = 0;
  end loop;
  perform private.platform_did(p_space, 'platform.paused', p_reason, 'Your Space is paused',
    s.name || ' is paused by WMT: ' || btrim(p_reason) || '. Nothing is missed or charged while it’s paused.');
  update public.subscriptions set trial_ends_at = trial_ends_at + c_park, next_charge_at = next_charge_at + c_park, grace_ends_at = grace_ends_at + c_park
   where space_id = p_space and status not in ('ended', 'blocked');
  update public.membership_exits set access_until = access_until + c_park where space_id = p_space and ended_at is null;
  update public.extension_requests set deadline = deadline + c_park where space_id = p_space and status = 'pending';
  update public.pardon_requests set created_at = created_at + c_park where space_id = p_space and status = 'open';
  -- Any that couldn't be closed are found again when it opens.
  delete from private.day_close_queue where space_id = p_space and status in ('pending', 'retry');
  update public.spaces set status = 'suspended', paused_at = private.rules_now() where id = p_space;
  return public.platform_spaces();
end;
$function$;
