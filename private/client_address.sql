-- private.client_address()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221112000_f11_rate_limits.sql

CREATE OR REPLACE FUNCTION private.client_address()
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select coalesce(nullif(btrim(h ->> 'cf-connecting-ip'), ''),
                  nullif(btrim(split_part(h ->> 'x-forwarded-for', ',', 1)), ''),
                  nullif(btrim(h ->> 'x-real-ip'), ''),
                  'unknown')
    from (select coalesce(nullif(current_setting('request.headers', true), ''), '{}')::json as h) x
$function$;
