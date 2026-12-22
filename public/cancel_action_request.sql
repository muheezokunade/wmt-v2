-- public.cancel_action_request(p_request uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222000000_action_requests.sql

CREATE OR REPLACE FUNCTION public.cancel_action_request(p_request uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  r public.action_requests;
begin
  select * into r from public.action_requests where id = p_request and user_id = v_user for update;
  if r.id is null or not private.is_member(r.space_id) then raise exception 'not_found' using errcode = 'P0002'; end if;
  if r.status <> 'waiting' then raise exception 'already_decided' using errcode = 'P0001'; end if;
  update public.action_requests set status = 'cancelled' where id = r.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_user, 'action_change.cancelled', 'action_requests', r.id, jsonb_build_object('kind', r.kind));
end;
$function$;
