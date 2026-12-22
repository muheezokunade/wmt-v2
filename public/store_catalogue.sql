-- public.store_catalogue()
-- Can run it: anon, authenticated, service_role
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION public.store_catalogue()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when not private.store_on() then jsonb_build_object('open', false, 'products', '[]'::jsonb, 'delivery', '[]'::jsonb)
  else jsonb_build_object('open', true,
    'products', coalesce((select jsonb_agg(private.store_product_json(p) order by p.created_at, p.id) from public.store_products p join public.spaces s on s.id = p.space_id where s.slug = 'wmt' and p.shown), '[]'),
    'delivery', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'price_kobo', d.price_kobo, 'needs_address', d.needs_address) order by d.position, d.id)
                            from public.store_delivery d join public.spaces s on s.id = d.space_id where s.slug = 'wmt' and d.shown), '[]')) end
$function$;
