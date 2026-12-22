-- private.rate_limit_hit(p_rule text, p_key text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221112000_f11_rate_limits.sql

CREATE OR REPLACE FUNCTION private.rate_limit_hit(p_rule text, p_key text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_rule private.rate_limit_rules;
  v_window timestamptz;
  v_hits integer;
begin
  select * into v_rule from private.rate_limit_rules where name = p_rule;
  if not found then return; end if;
  v_window := to_timestamp(floor(extract(epoch from now()) / v_rule.period_seconds) * v_rule.period_seconds);
  insert into private.rate_limit_hits as h (rule, key, window_start, hits) values (p_rule, p_key, v_window, 1)
  on conflict (rule, key, window_start) do update set hits = h.hits + 1
  returning hits into v_hits;
  if v_hits > v_rule.max_hits then perform private.rate_limit_refuse(p_rule, v_rule.period_seconds); end if;
  -- Old windows are only counters; clear a few each time so the table stays small.
  delete from private.rate_limit_hits
   where ctid in (select ctid from private.rate_limit_hits where window_start < now() - interval '1 day' limit 50);
end $function$;
