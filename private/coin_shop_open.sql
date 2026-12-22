-- private.coin_shop_open(p_space uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221510000_g05_coin_shop.sql

CREATE OR REPLACE FUNCTION private.coin_shop_open(p_space uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select public.feature_enabled('coin_shop', p_space)
     and coalesce((select module_shop from public.space_settings where space_id = p_space), false)
$function$;
