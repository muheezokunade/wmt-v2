-- private.store_product_json(p store_products)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION private.store_product_json(p store_products)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('id', p.id, 'slug', p.slug, 'name', p.name, 'type', p.type, 'collection', p.collection, 'description', p.description,
    'price_kobo', p.price_kobo, 'drop_at', p.drop_at, 'limited', p.limited,
    'contribution', jsonb_build_object('basis', p.contribution_basis, 'value', p.contribution_value),
    'variants', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'colour', v.colour, 'hex', v.hex, 'size', v.size, 'stock', v.stock) order by v.position, v.id)
                            from public.store_variants v where v.product_id = p.id and v.sold), '[]'),
    'bundle_of', coalesce((select jsonb_agg(jsonb_build_object('product_id', b.product_id, 'quantity', b.quantity) order by b.position, b.product_id)
                             from public.store_bundle_items b where b.bundle_id = p.id), '[]'))
$function$;
