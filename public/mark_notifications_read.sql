-- public.mark_notifications_read(p_ids uuid[])
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261222090000_inbox.sql

CREATE OR REPLACE FUNCTION public.mark_notifications_read(p_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_count integer;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.notifications
     set read_at = now()
   where user_id = v_user and read_at is null and send_after <= now()
     and (p_ids is null or id = any (p_ids));
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;
