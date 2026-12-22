-- public.whatsapp_start(p_phone text, p_agree boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221490000_mt07_whatsapp.sql

CREATE OR REPLACE FUNCTION public.whatsapp_start(p_phone text, p_agree boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[\s().-]', '', 'g');
  v_code text;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.whatsapp_on() then raise exception 'not_open' using errcode = 'P0001'; end if;
  if p_agree is not true then raise exception 'not_agreed' using errcode = 'P0001'; end if;
  if v_phone ~ '^00' then v_phone := '+' || substr(v_phone, 3); end if;
  if v_phone ~ '^0[789][01][0-9]{8}$' then v_phone := '+234' || substr(v_phone, 2); end if;   -- 0803… as Nigerians write it
  if v_phone !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'bad_phone' using errcode = 'P0001'; end if;
  perform private.rate_limit_hit('whatsapp_code_member', v_user::text);
  perform private.rate_limit_hit('whatsapp_code_phone', v_phone);

  insert into public.whatsapp_contacts (user_id, phone) values (v_user, v_phone)
  on conflict (user_id) do update set phone = excluded.phone, asked_at = now(), verified_at = null, stopped_at = null;
  -- Whatever was waiting was for the number before, or an older code.
  update public.whatsapp_messages set status = 'skipped', fields = '{}' where user_id = v_user and status = 'queued';
  -- Six digits from 4 random bytes; the remainder's bias over 2^32 is far too small to help a guess.
  v_code := lpad(((('x' || encode(extensions.gen_random_bytes(4), 'hex'))::bit(32)::bigint & 4294967295) % 1000000)::text, 6, '0');
  insert into private.whatsapp_codes (user_id, code_hash, expires_at)
  values (v_user, encode(extensions.digest(v_user::text || ':' || v_code, 'sha256'), 'hex'), private.rules_now() + interval '10 minutes')
  on conflict (user_id) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, tries = 0;
  insert into public.whatsapp_messages (user_id, template, fields, send_after, expires_at)
  values (v_user, 'verify_number', array[v_code], private.rules_now(), private.rules_now() + interval '10 minutes');
end;
$function$;
