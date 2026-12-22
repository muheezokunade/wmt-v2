-- public.whatsapp_confirm(p_code text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221490000_mt07_whatsapp.sql

CREATE OR REPLACE FUNCTION public.whatsapp_confirm(p_code text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_row private.whatsapp_codes;
  v_phone text;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.whatsapp_on() then raise exception 'not_open' using errcode = 'P0001'; end if;
  update private.whatsapp_codes set tries = tries + 1 where user_id = v_user returning * into v_row;
  if v_row.user_id is null or v_row.tries > 5 or v_row.expires_at <= private.rules_now()
     or v_row.code_hash <> encode(extensions.digest(v_user::text || ':' || btrim(coalesce(p_code, '')), 'sha256'), 'hex') then
    return false;
  end if;
  delete from private.whatsapp_codes where user_id = v_user;
  select phone into v_phone from public.whatsapp_contacts where user_id = v_user and stopped_at is null for update;
  if v_phone is null then return false; end if;
  -- She has the phone in her hand, so the number is hers now, whoever had it before.
  update public.whatsapp_contacts set stopped_at = now() where phone = v_phone and user_id <> v_user and verified_at is not null and stopped_at is null;
  update public.whatsapp_contacts set verified_at = now() where user_id = v_user;
  return true;
end;
$function$;
