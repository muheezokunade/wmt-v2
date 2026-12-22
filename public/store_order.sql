-- public.store_order(p_code text)
-- Can run it: anon, authenticated, service_role
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION public.store_order(p_code text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$ select private.store_order_json(o) from public.store_orders o where o.code = p_code $function$;
