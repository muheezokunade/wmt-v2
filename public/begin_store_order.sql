-- public.begin_store_order(p_items jsonb, p_delivery uuid, p_buyer jsonb, p_visitor text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION public.begin_store_order(p_items jsonb, p_delivery uuid, p_buyer jsonb, p_visitor text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_line jsonb; v_product public.store_products; v_part uuid; v_parts uuid[]; v_picked uuid[]; v_names text[];
  v_delivery public.store_delivery; v_order public.store_orders; v_variant public.store_variants;
  v_quantity integer; v_items bigint := 0; v_share bigint := 0; v_one bigint; v_position integer := 0;
  v_needs jsonb := '{}'; v_rows jsonb := '[]'; v_key text;
  v_email text := lower(btrim(coalesce(p_buyer ->> 'email', ''))); v_name text := btrim(coalesce(p_buyer ->> 'name', ''));
  v_phone text := btrim(coalesce(p_buyer ->> 'phone', '')); v_address text := btrim(coalesce(p_buyer ->> 'address', ''));
begin
  if not private.store_on() then raise exception 'feature_paused' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 20 then raise exception 'bad_bag' using errcode = 'P0001'; end if;
  if char_length(v_name) not between 2 and 100 or v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or char_length(v_email) > 200
     or v_phone !~ '^\+?[0-9 ()-]{7,24}$' or char_length(v_address) > 400 then raise exception 'bad_buyer' using errcode = 'P0001'; end if;
  select * into v_delivery from public.store_delivery where id = p_delivery and space_id = v_space and shown;
  if not found then raise exception 'bad_delivery' using errcode = 'P0001'; end if;
  if v_delivery.needs_address and char_length(v_address) < 5 then raise exception 'bad_buyer' using errcode = 'P0001'; end if;
  perform private.rate_limit_hit('store_order_visitor', coalesce(nullif(p_visitor, ''), 'unknown'));
  perform private.rate_limit_hit('store_order_email', v_email);

  for v_line in select * from jsonb_array_elements(p_items) loop
    begin
      v_quantity := (v_line ->> 'quantity')::integer;
      v_picked := array(select x::uuid from jsonb_array_elements_text(v_line -> 'variant_ids') with ordinality as t(x, n) order by n);
      select * into v_product from public.store_products where id = (v_line ->> 'product_id')::uuid and space_id = v_space and shown;
    exception when others then raise exception 'bad_bag' using errcode = 'P0001';
    end;
    if v_product.id is null or v_quantity is null or v_quantity not between 1 and 10 then raise exception 'bad_bag' using errcode = 'P0001'; end if;
    if v_product.drop_at > private.rules_now() then raise exception 'not_dropped' using errcode = 'P0001'; end if;
    -- The products to pick from, in the order the page lists them: a bundle's items, or the product itself.
    v_parts := case when v_product.type = 'bundle' then array(select b.product_id from public.store_bundle_items b, generate_series(1, b.quantity) where b.bundle_id = v_product.id order by b.position, b.product_id)
                    else array[v_product.id] end;
    if cardinality(v_parts) = 0 or cardinality(v_parts) <> cardinality(v_picked) then raise exception 'bad_bag' using errcode = 'P0001'; end if;
    v_names := '{}';
    for i in 1 .. cardinality(v_parts) loop
      select * into v_variant from public.store_variants where id = v_picked[i] and product_id = v_parts[i] and sold;
      if not found then raise exception 'bad_bag' using errcode = 'P0001'; end if;
      v_needs := jsonb_set(v_needs, array[v_variant.id::text], to_jsonb(coalesce((v_needs ->> v_variant.id::text)::integer, 0) + v_quantity));
      v_names := v_names || (case when cardinality(v_parts) > 1 then (select name || ': ' from public.store_products where id = v_parts[i]) else '' end || concat_ws(', ', v_variant.colour, v_variant.size));
    end loop;
    v_items := v_items + v_product.price_kobo * v_quantity;
    v_one := private.store_share(v_product, v_quantity);
    v_share := v_share + v_one;                                             -- one unknown makes the whole unknown
    v_rows := v_rows || jsonb_build_object('name', v_product.name, 'detail', array_to_string(v_names, ' · '), 'quantity', v_quantity, 'price_kobo', v_product.price_kobo);
  end loop;

  -- Always in the same order, so two orders wait for each other instead of locking up.
  perform 1 from public.store_variants where id in (select k::uuid from jsonb_object_keys(v_needs) k) order by id for update;
  if exists (select 1 from jsonb_each_text(v_needs) n join public.store_variants v on v.id = n.key::uuid where v.stock < n.value::integer) then
    raise exception 'sold_out' using errcode = 'P0001';
  end if;
  update public.store_variants v set stock = v.stock - n.value::integer from jsonb_each_text(v_needs) n where v.id = n.key::uuid;

  insert into public.store_orders (space_id, code, reference, buyer, delivery_name, delivery_kobo, items_kobo, contribution_kobo, hold_until, placed_at)
  values (v_space, encode(extensions.gen_random_bytes(16), 'hex'), 'wmtstore_' || encode(extensions.gen_random_bytes(12), 'hex'),
    jsonb_build_object('name', v_name, 'email', v_email, 'phone', v_phone, 'address', case when v_delivery.needs_address then v_address else '' end),
    v_delivery.name, v_delivery.price_kobo, v_items, v_share, private.rules_now() + interval '45 minutes', private.rules_now())
  returning * into v_order;
  for v_line in select * from jsonb_array_elements(v_rows) loop
    v_position := v_position + 1;
    insert into public.store_order_items (order_id, position, name, detail, quantity, price_kobo)
    values (v_order.id, v_position, v_line ->> 'name', v_line ->> 'detail', (v_line ->> 'quantity')::smallint, (v_line ->> 'price_kobo')::bigint);
  end loop;
  for v_key in select * from jsonb_object_keys(v_needs) loop
    insert into public.store_order_stock (order_id, variant_id, quantity) values (v_order.id, v_key::uuid, (v_needs ->> v_key)::integer);
  end loop;
  return jsonb_build_object('order_code', v_order.code, 'reference', v_order.reference, 'amount_kobo', v_order.total_kobo, 'currency', 'NGN', 'email', v_email);
end;
$function$;
