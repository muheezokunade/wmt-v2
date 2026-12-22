-- private.lock_coin_balance(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221142000_f04_coin_guard.sql

CREATE OR REPLACE FUNCTION private.lock_coin_balance(p_space uuid, p_user uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_coins integer;
begin
  select m.coins into v_coins from public.member_stats m
   where m.space_id = p_space and m.user_id = p_user
   for update;
  return coalesce(v_coins,0);
end;
$function$;
