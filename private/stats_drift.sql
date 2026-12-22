-- private.stats_drift()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270109090000_rewards_engine.sql

CREATE OR REPLACE FUNCTION private.stats_drift()
 RETURNS TABLE(space_id uuid, user_id uuid, coins integer, ledger_coins bigint, xp integer, ledger_xp bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select m.space_id, m.user_id, m.coins, coalesce(c.sum, 0), m.xp, coalesce(x.sum, 0)
    from public.member_stats m
    left join (select l.space_id, l.user_id, sum(l.amount) from public.coin_ledger l group by 1, 2) c
      on c.space_id = m.space_id and c.user_id = m.user_id
    left join (select l.space_id, l.user_id, sum(l.amount) from public.xp_ledger l group by 1, 2) x
      on x.space_id = m.space_id and x.user_id = m.user_id
   where m.coins <> coalesce(c.sum, 0) or m.xp <> coalesce(x.sum, 0)
$function$;
