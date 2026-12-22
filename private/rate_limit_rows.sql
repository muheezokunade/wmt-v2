-- private.rate_limit_rows(p_rule text, p_count bigint)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221112000_f11_rate_limits.sql

CREATE OR REPLACE FUNCTION private.rate_limit_rows(p_rule text, p_count bigint)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_rule private.rate_limit_rules;
begin
  select * into v_rule from private.rate_limit_rules where name = p_rule;
  if found and p_count >= v_rule.max_hits then perform private.rate_limit_refuse(p_rule, v_rule.period_seconds); end if;
end $function$;
