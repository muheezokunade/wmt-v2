-- public.whatsapp_stop(p_phone text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221490000_mt07_whatsapp.sql

CREATE OR REPLACE FUNCTION public.whatsapp_stop(p_phone text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare n integer;
begin
  with stopped as (
    update public.whatsapp_contacts set stopped_at = now() where phone = p_phone and stopped_at is null returning user_id
  ), dropped as (
    update public.whatsapp_messages m set status = 'skipped', fields = '{}' from stopped where m.user_id = stopped.user_id and m.status = 'queued'
  ) select count(*) into n from stopped;
  return n;
end;
$function$;
