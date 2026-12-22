-- private.platform_did(p_space uuid, p_action text, p_reason text, p_title text, p_body text, p_details jsonb)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221540000_mt05_platform_console.sql

CREATE OR REPLACE FUNCTION private.platform_did(p_space uuid, p_action text, p_reason text, p_title text, p_body text, p_details jsonb DEFAULT '{}'::jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_log uuid;
begin
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), p_action, 'spaces', p_space, p_details || jsonb_build_object('reason', btrim(p_reason)))
  returning id into v_log;
  perform private.queue_notification(p_space, m.user_id, 'system', p_title, p_body, '/you', 'platform:' || v_log, true)
     from public.memberships m where m.space_id = p_space and m.role = 'owner' and m.status = 'active';
end;
$function$;
