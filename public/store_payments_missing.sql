-- public.store_payments_missing(p_references text[])
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION public.store_payments_missing(p_references text[])
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(array_agg(r), '{}') from unnest(p_references) r where not exists (select 1 from public.store_orders o where o.reference = r and o.paid_at is not null)
$function$;
