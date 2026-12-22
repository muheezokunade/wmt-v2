-- public.store_admin(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION public.store_admin(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_buyers boolean := private.is_platform_staff('{approver}');
begin
  perform private.store_admin_only(p_space);
  return jsonb_build_object('open', private.store_on(), 'buyers', v_buyers,
    'products', coalesce((select jsonb_agg(private.store_product_json(p) || jsonb_build_object('shown', p.shown, 'cost_kobo', p.cost_kobo) order by p.created_at, p.id) from public.store_products p where p.space_id = p_space), '[]'),
    'delivery', coalesce((select jsonb_agg(to_jsonb(d) - 'space_id' order by d.position, d.id) from public.store_delivery d where d.space_id = p_space), '[]'),
    'orders', coalesce((select jsonb_agg(private.store_order_json(o) || jsonb_build_object('id', o.id, 'buyer', case when v_buyers then o.buyer end, 'note', o.note) order by o.placed_at desc)
                from (select * from public.store_orders where space_id = p_space order by (status in ('paid', 'packed', 'sent')) desc, placed_at desc limit 300) o), '[]'),
    'contributed', (select jsonb_build_object('total_kobo', coalesce(sum(contribution_kobo), 0), 'undecided', count(*) filter (where contribution_kobo is null),
        'quarters', coalesce((select jsonb_agg(jsonb_build_object('quarter', to_char(q.q, 'FMMon') || ' to ' || to_char(q.q + interval '2 months', 'FMMon YYYY'), 'sales_kobo', q.sales, 'contributed_kobo', q.given) order by q.q desc)
          from (select date_trunc('quarter', paid_at at time zone 'Africa/Lagos') q, sum(items_kobo) sales, coalesce(sum(contribution_kobo), 0) given
                  from public.store_orders where space_id = p_space and paid_at is not null and status <> 'refunded' group by 1) q), '[]'))
      from public.store_orders where space_id = p_space and paid_at is not null and status <> 'refunded'));
end;
$function$;
