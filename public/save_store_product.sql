-- public.save_store_product(p_space uuid, p_id uuid, p_product jsonb)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION public.save_store_product(p_space uuid, p_id uuid, p_product jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid := p_id; v jsonb; v_kept uuid[] := '{}'; v_row uuid; v_at integer := 0; v_bundle boolean := p_product ->> 'type' = 'bundle'; v_before jsonb;
begin
  perform private.store_admin_only(p_space);
  perform private.store_open_only();
  if v_id is null then
    insert into public.store_products (space_id, slug, name, type, price_kobo) values (p_space, p_product ->> 'slug', p_product ->> 'name', p_product ->> 'type', (p_product ->> 'price_kobo')::bigint) returning id into v_id;
  else
    select to_jsonb(p) into v_before from public.store_products p where p.id = v_id and p.space_id = p_space for update;
    if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
    if v_before ->> 'type' <> p_product ->> 'type' then raise exception 'type_fixed' using errcode = 'P0001'; end if;
  end if;
  update public.store_products set slug = p_product ->> 'slug', name = btrim(p_product ->> 'name'), collection = nullif(btrim(p_product ->> 'collection'), ''),
      description = coalesce(p_product ->> 'description', ''), price_kobo = (p_product ->> 'price_kobo')::bigint,
      cost_kobo = case when p_product ? 'cost_kobo' then (p_product ->> 'cost_kobo')::bigint else cost_kobo end,
      drop_at = (p_product ->> 'drop_at')::timestamptz, limited = coalesce((p_product ->> 'limited')::boolean, false),
      contribution_basis = coalesce(p_product #>> '{contribution,basis}', 'revenue'), contribution_value = (p_product #>> '{contribution,value}')::bigint,
      shown = coalesce((p_product ->> 'shown')::boolean, false)
   where id = v_id;

  if v_bundle then
    delete from public.store_bundle_items where bundle_id = v_id;
    for v in select * from jsonb_array_elements(coalesce(p_product -> 'bundle_of', '[]')) loop
      v_at := v_at + 1;
      if not exists (select 1 from public.store_products where id = (v ->> 'product_id')::uuid and space_id = p_space and type <> 'bundle') then raise exception 'bad_bundle' using errcode = 'P0001'; end if;
      insert into public.store_bundle_items (bundle_id, product_id, quantity, position) values (v_id, (v ->> 'product_id')::uuid, (v ->> 'quantity')::smallint, v_at);
    end loop;
  else
    perform 1 from public.store_variants where product_id = v_id order by id for update;
    for v in select * from jsonb_array_elements(coalesce(p_product -> 'variants', '[]')) loop
      v_at := v_at + 1;
      v_row := null;
      if v ->> 'id' ~ '^[0-9a-f-]{36}$' then
        if v ? 'was' and exists (select 1 from public.store_variants where id = (v ->> 'id')::uuid and product_id = v_id and stock <> (v ->> 'was')::integer) then
          raise exception 'stock_changed' using errcode = 'P0001';
        end if;
        update public.store_variants set colour = btrim(v ->> 'colour'), hex = v ->> 'hex', size = nullif(btrim(v ->> 'size'), ''), stock = (v ->> 'stock')::integer, sold = true, position = v_at
         where id = (v ->> 'id')::uuid and product_id = v_id returning id into v_row;
      end if;
      if v_row is null then
        insert into public.store_variants (product_id, colour, hex, size, stock, position)
        values (v_id, btrim(v ->> 'colour'), v ->> 'hex', nullif(btrim(v ->> 'size'), ''), (v ->> 'stock')::integer, v_at) returning id into v_row;
      end if;
      v_kept := v_kept || v_row;
    end loop;
    update public.store_variants set sold = false where product_id = v_id and not id = any (v_kept);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'store_product.saved', 'store_products', v_id, jsonb_build_object('before', v_before, 'after', (select to_jsonb(p) from public.store_products p where p.id = v_id)));
  return v_id;
end;
$function$;
