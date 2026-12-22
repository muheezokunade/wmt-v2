-- private.space_name(p_name text, p_is_wmt boolean)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221520000_mt01_create_space.sql

CREATE OR REPLACE FUNCTION private.space_name(p_name text, p_is_wmt boolean DEFAULT false)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  v_name text := regexp_replace(btrim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_plain text := regexp_replace(lower(v_name), '[^a-z0-9]', '', 'g');
begin
  if char_length(v_name) not between 3 and 60 then raise exception 'bad_name' using errcode = '22023'; end if;
  if not p_is_wmt and (v_plain like 'wemovetomorrow%' or v_plain ~ '^wmt(official|app|team|admin|support)?[0-9]*$') then
    raise exception 'name_taken' using errcode = '22023';
  end if;
  return v_name;
end;
$function$;
