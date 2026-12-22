-- private.ledger_to_stats()
-- Can run it: only other database functions
-- Trigger: coin_ledger_stats on coin_ledger, xp_ledger_stats on xp_ledger
-- Migrations that create or patch it:
--   20261209090000_day_engine.sql

CREATE OR REPLACE FUNCTION private.ledger_to_stats()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into public.member_stats as m (space_id, user_id, coins, xp)
  values (new.space_id, new.user_id,
          case when tg_table_name = 'coin_ledger' then new.amount else 0 end,
          case when tg_table_name = 'xp_ledger' then new.amount else 0 end)
  on conflict (space_id, user_id) do update
    set coins = m.coins + excluded.coins, xp = m.xp + excluded.xp, updated_at = now();
  return new;
end;
$function$;
