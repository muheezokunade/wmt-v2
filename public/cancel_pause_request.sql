-- public.cancel_pause_request(p_request uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221900000_pause_requests.sql

CREATE OR REPLACE FUNCTION public.cancel_pause_request(p_request uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  r public.pause_requests;
begin
  select * into r from public.pause_requests where id = p_request and user_id = v_user for update;
  if r.id is null or not private.is_member(r.space_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not (r.status = 'waiting'
          or (r.status = 'approved' and r.effective_from > private.member_date(r.space_id, v_user))) then
    raise exception 'already_started' using errcode = 'P0001';
  end if;
  if r.pause_id is not null then
    update public.pauses set cancelled_at = now() where id = r.pause_id and cancelled_at is null;
  end if;
  update public.pause_requests set status = 'cancelled' where id = r.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_user, 'pause.cancelled', 'pause_requests', r.id, jsonb_build_object('was', r.status));
end;
$function$;
