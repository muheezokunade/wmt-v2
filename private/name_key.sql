-- private.name_key(p_name text)
-- Can run it: anon, authenticated, service_role
-- Migrations that create or patch it:
--   20270222168000_unique_names.sql

CREATE OR REPLACE FUNCTION private.name_key(p_name text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO ''
AS $function$
  -- NFKC (no-break spaces, letters typed in two parts), lower case, NFKC again (a few letters, such as İ with an
  -- accent, change form when lowered, and the key must be its own key), curly and other apostrophes made one, then
  -- white space as before.
  select nullif(btrim(regexp_replace(
           translate(normalize(lower(normalize(p_name, NFKC)), NFKC), '’‘ʼ`', ''''''''''),
           '\s+', ' ', 'g')), '')
$function$;
