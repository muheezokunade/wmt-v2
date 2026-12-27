-- private.whatsapp_e164(p_phone text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222897500_whatsapp_numbers.sql

CREATE OR REPLACE FUNCTION private.whatsapp_e164(p_phone text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  v_parts text[] := regexp_split_to_array(coalesce(p_phone, ''), '\s*([/,;|&\n]|\mor\M|\mand\M)\s*', 'i');
  v_try text[];
  v_part text;
  v text;
begin
  v_try := array(select x from unnest(v_parts) x where x ~* 'whats\s*app') || v_parts;   -- the marked one first
  foreach v_part in array v_try loop
    v := regexp_replace(v_part, '[^0-9+]', '', 'g');              -- spaces, brackets, dashes, words
    v := left(v, 1) || replace(substr(v, 2), '+', '');           -- a plus only at the start
    if v ~ '^00' then v := '+' || substr(v, 3); end if;
    if v ~ '^\+?2340[789][01][0-9]{8}$' then v := '+234' || right(v, 10); end if;   -- +234 (0) 803…
    if v ~ '^0[789][01][0-9]{8}$' then v := '+234' || substr(v, 2); end if;         -- 0803… as Nigerians write it
    if v ~ '^[789][01][0-9]{8}$' then v := '+234' || v; end if;                     -- the same without the 0
    if v ~ '^234[789][01][0-9]{8}$' then v := '+' || v; end if;                     -- 234803… without the plus
    if v ~ '^\+[1-9][0-9]{7,14}$' then return v; end if;
  end loop;
  return null;
end;
$function$;
