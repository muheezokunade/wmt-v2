-- public.save_store_delivery(p_space uuid, p_id uuid, p_name text, p_price_kobo bigint, p_needs_address boolean, p_shown boolean)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION public.save_store_delivery(p_space uuid, p_id uuid, p_name text, p_price_kobo bigint, p_needs_address boolean, p_shown boolean)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid := p_id;
begin
  perform private.store_admin_only(p_space);
  perform private.store_open_only();
  if v_id is null then
    insert into public.store_delivery (space_id, name, price_kobo, needs_address, shown) values (p_space, btrim(p_name), p_price_kobo, p_needs_address, p_shown) returning id into v_id;
  else
    update public.store_delivery set name = btrim(p_name), price_kobo = p_price_kobo, needs_address = p_needs_address, shown = p_shown where id = v_id and space_id = p_space;
    if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'store_delivery.saved', 'store_delivery', v_id, jsonb_build_object('name', p_name, 'price_kobo', p_price_kobo, 'shown', p_shown));
  return v_id;
end;
$function$;
