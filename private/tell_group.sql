-- private.tell_group(p_space uuid, p_title text, p_body text, p_key text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222270000_close_group.sql

CREATE OR REPLACE FUNCTION private.tell_group(p_space uuid, p_title text, p_body text, p_key text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.queue_notification(p_space, m.user_id, 'system', left(p_title, 80), left(p_body, 200), '/today', p_key)
    from public.memberships m where m.space_id = p_space and m.status = 'active' and m.user_id is distinct from private.current_user_id()
$function$;
