-- private.store_order_json(o store_orders)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION private.store_order_json(o store_orders)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('code', o.code, 'status', o.status, 'placed_at', o.placed_at, 'delivery_name', o.delivery_name, 'delivery_kobo', o.delivery_kobo,
    'total_kobo', o.total_kobo, 'contribution_kobo', o.contribution_kobo,
    'items', (select coalesce(jsonb_agg(jsonb_build_object('name', i.name, 'detail', i.detail, 'quantity', i.quantity, 'price_kobo', i.price_kobo) order by i.position), '[]')
                from public.store_order_items i where i.order_id = o.id))
$function$;
