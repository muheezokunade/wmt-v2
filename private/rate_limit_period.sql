-- private.rate_limit_period(p_rule text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221112000_f11_rate_limits.sql

CREATE OR REPLACE FUNCTION private.rate_limit_period(p_rule text)
 RETURNS interval
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select make_interval(secs => coalesce((select period_seconds from private.rate_limit_rules where name = p_rule), 0))
$function$;
