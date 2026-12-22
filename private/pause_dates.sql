-- private.pause_dates(p_start date, p_end date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221900000_pause_requests.sql

CREATE OR REPLACE FUNCTION private.pause_dates(p_start date, p_end date)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case when p_start = p_end then to_char(p_start, 'Dy FMDD Mon')
              else to_char(p_start, 'Dy FMDD Mon') || ' to ' || to_char(p_end, 'Dy FMDD Mon') end
$function$;
