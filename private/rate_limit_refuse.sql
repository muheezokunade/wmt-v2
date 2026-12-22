-- private.rate_limit_refuse(p_rule text, p_period integer)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221112000_f11_rate_limits.sql

CREATE OR REPLACE FUNCTION private.rate_limit_refuse(p_rule text, p_period integer)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  raise exception 'slow_down' using errcode = 'PT429', detail = p_rule,
    hint = format('Try again in %s seconds', p_period);
end $function$;
