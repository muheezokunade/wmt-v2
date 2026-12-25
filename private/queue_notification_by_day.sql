-- private.queue_notification_by_day(p_space uuid, p_user uuid, p_kind text, p_title text, p_body text, p_url text, p_key text, p_urgent boolean)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222730000_notices_wait.sql

CREATE OR REPLACE FUNCTION private.queue_notification_by_day(p_space uuid, p_user uuid, p_kind text, p_title text, p_body text, p_url text, p_key text, p_urgent boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.queue_notification(p_space, p_user, p_kind, p_title, p_body, p_url, p_key, p_urgent);
  update public.notifications set send_after = private.after_quiet_hours(p_space, p_user, send_after)
   where space_id = p_space and user_id = p_user and dedupe_key = p_key and push_status in ('queued', 'off')
     and send_after < private.after_quiet_hours(p_space, p_user, send_after);
end $function$;
