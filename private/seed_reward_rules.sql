-- private.seed_reward_rules()
-- Can run it: only other database functions
-- Trigger: spaces_reward_rules on spaces
-- Migrations that create or patch it:
--   20270109090000_rewards_engine.sql

CREATE OR REPLACE FUNCTION private.seed_reward_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into public.reward_rules (space_id, rule, xp, capped)
  select new.id, d.rule, d.xp, d.capped from private.reward_defaults() d on conflict do nothing;
  return null;
end;
$function$;
