-- private.extension_day(p_at timestamp with time zone, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270220097000_extension_requests.sql

CREATE OR REPLACE FUNCTION private.extension_day(p_at timestamp with time zone, p_user uuid)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select to_char(p_at at time zone coalesce((select time_zone from public.profiles where id = p_user), 'Africa/Lagos'), 'Dy FMDD Mon')
$function$;
