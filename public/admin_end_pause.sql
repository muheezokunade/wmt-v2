-- public.admin_end_pause(p_request uuid, p_mistake boolean, p_reason text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222899000_end_pause.sql

CREATE OR REPLACE FUNCTION public.admin_end_pause(p_request uuid, p_mistake boolean, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin uuid := private.current_user_id();
  r public.pause_requests;
  v_today date;
  v_done jsonb;
  v_counted integer;
  v_kept integer;
begin
  select * into r from public.pause_requests where id = p_request;
  if r.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.require_admin(r.space_id);
  if char_length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'reason_too_short' using errcode = '22023'; end if;
  if char_length(btrim(p_reason)) > 500 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  perform private.lock_pauses(r.space_id, r.user_id);
  v_today := private.member_date(r.space_id, r.user_id);
  v_done := private.end_pause_steps(r.id, coalesce(p_mistake, false), v_admin);
  v_counted := (v_done ->> 'counted')::integer;
  v_kept := (v_done ->> 'kept')::integer;
  update public.pause_requests set end_reason = btrim(p_reason) where id = r.id;

  if not (v_done ->> 'started')::boolean then
    perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your pause is cancelled',
      'An admin cancelled it before it started. Your actions count as normal.', '/you/grace/pause', 'pause-ended:' || r.id);
  else
    perform private.queue_notification(r.space_id, r.user_id, 'system',
      case when (v_done ->> 'today_counts')::boolean then 'Your pause is cancelled' else 'Your pause has ended' end, left(
      case when (v_done ->> 'today_counts')::boolean then 'An admin cancelled it: it was a mistake. Today counts as normal.'
           when coalesce(p_mistake, false) then
             'An admin ended it: it was a mistake. ' ||
             case when v_counted = 0 then ''
                  else v_counted || case when v_counted = 1 then ' past day now counts' else ' past days now count' end || ', from what you ticked. ' end ||
             case when v_kept = 0 then '' else v_kept || case when v_kept = 1 then ' stays paused. ' else ' stay paused. ' end end
           else 'An admin ended it. Today stays paused. ' end
      || case when (v_done ->> 'today_counts')::boolean then ''
              else 'Your actions count again from tomorrow, ' || to_char(v_today + 1, 'FMDy FMDD FMMon') || '.' end, 200),
      '/you/grace/pause', 'pause-ended:' || r.id);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_admin,
          case when not (v_done ->> 'started')::boolean then 'pause.cancelled_by_admin'
               when (v_done ->> 'today_counts')::boolean then 'pause.cancelled_as_mistake'
               when coalesce(p_mistake, false) then 'pause.ended_as_mistake' else 'pause.ended_by_admin' end,
          'pause_requests', r.id,
          jsonb_build_object('member', r.user_id, 'from', coalesce(r.effective_from, r.start_day), 'end_was', r.end_day,
                             'end', least(r.end_day, v_today), 'counted', v_counted, 'kept', v_kept, 'reason', btrim(p_reason)));
  return v_done;
end;
$function$;
