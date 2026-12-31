-- private.delete_sign_ups(p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222250000_delete_sign_ups.sql
--   20270222997565_event_feedback.sql

CREATE OR REPLACE FUNCTION private.delete_sign_ups(p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_email text;
begin
  select lower(btrim(email)) into v_email from auth.users where id = p_user and email_confirmed_at is not null;
  if coalesce(v_email, '') = '' then return; end if;
  delete from public.website_registrations where lower(btrim(email)) = v_email;
  delete from public.event_registrations where email = v_email;
  delete from public.event_feedback where email = v_email;
end;
$function$;
