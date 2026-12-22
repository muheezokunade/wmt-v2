-- private.award_xp(p_space uuid, p_user uuid, p_rule text, p_key text, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270109090000_rewards_engine.sql

CREATE OR REPLACE FUNCTION private.award_xp(p_space uuid, p_user uuid, p_rule text, p_key text, p_day date DEFAULT NULL::date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_xp integer := private.reward_xp(p_space, p_rule);
  v_id uuid;
  v_amount integer;
begin
  if v_xp <= 0 then return 0; end if;
  insert into public.xp_ledger (space_id, user_id, amount, reason, key, day)
  values (p_space, p_user, v_xp, p_rule, p_key, p_day)
  on conflict (space_id, user_id, key) do nothing
  returning id, amount into v_id, v_amount;
  return coalesce(v_amount, 0);
end;
$function$;
