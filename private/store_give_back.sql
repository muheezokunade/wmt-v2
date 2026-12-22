-- private.store_give_back(p_order uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION private.store_give_back(p_order uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.store_orders set holds_stock = false where id = p_order and holds_stock;
  if not found then return; end if;
  perform 1 from public.store_variants v join public.store_order_stock t on t.variant_id = v.id where t.order_id = p_order order by v.id for update of v;
  update public.store_variants v set stock = least(v.stock + t.quantity, 100000) from public.store_order_stock t where t.order_id = p_order and v.id = t.variant_id;
end;
$function$;
