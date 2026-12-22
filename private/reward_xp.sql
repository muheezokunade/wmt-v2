-- private.reward_xp(p_space uuid, p_rule text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270109090000_rewards_engine.sql

CREATE OR REPLACE FUNCTION private.reward_xp(p_space uuid, p_rule text)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce((select xp from public.reward_rules where space_id = p_space and rule = p_rule),
                  (select xp from private.reward_defaults() where rule = p_rule), 0)
$function$;
