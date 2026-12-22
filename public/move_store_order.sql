-- public.move_store_order(p_order uuid, p_status text, p_note text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION public.move_store_order(p_order uuid, p_status text, p_note text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_order public.store_orders;
begin
  select * into v_order from public.store_orders where id = p_order for update;
  if not found then raise exception 'not_allowed' using errcode = '42501'; end if;
  perform private.store_admin_only(v_order.space_id);
  if v_order.status = p_status then return; end if;                          -- a second tap
  if (v_order.status, p_status) not in (('paid', 'packed'), ('packed', 'sent'), ('sent', 'delivered')) then raise exception 'wrong_step' using errcode = 'P0001'; end if;
  update public.store_orders set status = p_status, note = coalesce(nullif(btrim(p_note), ''), note) where id = p_order;
  -- Never the buyer's details in the log.
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_order.space_id, private.current_user_id(), 'store_order.' || p_status, 'store_orders', p_order, jsonb_build_object('before', v_order.status, 'after', p_status));
end;
$function$;
