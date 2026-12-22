-- private.family_audit(p_space uuid, p_action text, p_target uuid, p_details jsonb)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261205090000_buddy_families.sql

CREATE OR REPLACE FUNCTION private.family_audit(p_space uuid, p_action text, p_target uuid, p_details jsonb)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), p_action, 'buddy_families', p_target, p_details)
$function$;
