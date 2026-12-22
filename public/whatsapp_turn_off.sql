-- public.whatsapp_turn_off()
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221490000_mt07_whatsapp.sql

CREATE OR REPLACE FUNCTION public.whatsapp_turn_off()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.whatsapp_messages set status = 'skipped', fields = '{}' where user_id = v_user and status = 'queued';
  delete from private.whatsapp_codes where user_id = v_user;
  delete from public.whatsapp_contacts where user_id = v_user;
end;
$function$;
