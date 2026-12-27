-- public.admin_end_pause_preview(p_request uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222899000_end_pause.sql

CREATE OR REPLACE FUNCTION public.admin_end_pause_preview(p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r public.pause_requests;
  v_end jsonb;
  v_mistake jsonb;
  v_fee date;
begin
  select * into r from public.pause_requests where id = p_request;
  if r.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.require_admin(r.space_id);
  perform private.lock_pauses(r.space_id, r.user_id);
  v_fee := private.end_pause_fee(r.space_id, r.user_id);
  begin
    v_end := private.end_pause_steps(r.id, false, null);
    v_end := v_end || jsonb_build_object('fee_after', private.end_pause_fee(r.space_id, r.user_id));
    raise exception using errcode = 'P0001', message = 'wmt_preview_undo';
  exception when sqlstate 'P0001' then
    if sqlerrm = 'not_running' then v_end := null; elsif sqlerrm <> 'wmt_preview_undo' then raise; end if;
  end;
  if r.pause_id is not null and coalesce(r.effective_from, r.start_day) <= private.member_date(r.space_id, r.user_id) then
    begin
      v_mistake := private.end_pause_steps(r.id, true, null);
      v_mistake := v_mistake || jsonb_build_object('fee_after', private.end_pause_fee(r.space_id, r.user_id));
      raise exception using errcode = 'P0001', message = 'wmt_preview_undo';
    exception when sqlstate 'P0001' then
      if sqlerrm in ('not_running', 'not_for_some_actions') then v_mistake := null; elsif sqlerrm <> 'wmt_preview_undo' then raise; end if;
    end;
  end if;
  return jsonb_build_object('today', private.member_date(r.space_id, r.user_id), 'fee_now', v_fee,
                            'end', v_end, 'mistake', v_mistake);
end;
$function$;
