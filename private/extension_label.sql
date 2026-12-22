-- private.extension_label(p_kind text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270220097000_extension_requests.sql

CREATE OR REPLACE FUNCTION private.extension_label(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case p_kind when 'donation' then 'missed-day donation' else 'membership renewal' end
$function$;
