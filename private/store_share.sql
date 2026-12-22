-- private.store_share(p store_products, p_quantity integer)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION private.store_share(p store_products, p_quantity integer)
 RETURNS bigint
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case when p.contribution_value is null then null
    when p.contribution_basis = 'fixed' then least(p.contribution_value, p.price_kobo) * p_quantity
    when p.contribution_basis = 'revenue' then p.price_kobo * p_quantity * p.contribution_value / 100
    when p.cost_kobo is null then null
    else greatest(p.price_kobo - p.cost_kobo, 0) * p_quantity * p.contribution_value / 100 end
$function$;
