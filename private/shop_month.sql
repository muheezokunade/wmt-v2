-- private.shop_month(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221510000_g05_coin_shop.sql

CREATE OR REPLACE FUNCTION private.shop_month(p_space uuid, p_user uuid)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select date_trunc('month', private.rules_now() at time zone private.member_time_zone(p_space, p_user))::date
$function$;
