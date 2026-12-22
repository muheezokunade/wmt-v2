-- private.reward_capped(p_space uuid, p_rule text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270109090000_rewards_engine.sql

CREATE OR REPLACE FUNCTION private.reward_capped(p_space uuid, p_rule text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select capped from public.reward_rules where space_id = p_space and rule = p_rule),
                  (select capped from private.reward_defaults() where rule = p_rule), false)
$function$;
