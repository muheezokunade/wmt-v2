-- private.check_coin_balance()
-- Can run it: only other database functions
-- Trigger: member_stats_coins_nonnegative on member_stats
-- Migrations that create or patch it:
--   20270221458000_coin_balance_backstop.sql

CREATE OR REPLACE FUNCTION private.check_coin_balance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select from public.member_stats
              where space_id = new.space_id and user_id = new.user_id and coins < 0) then
    raise exception using errcode = '23514', message = 'negative coin balance',
      constraint = 'member_stats_coins_nonnegative';
  end if;
  return null;
end;
$function$;
