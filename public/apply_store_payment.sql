-- public.apply_store_payment(p_reference text, p_verified jsonb)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION public.apply_store_payment(p_reference text, p_verified jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_order public.store_orders; v_short boolean := false;
begin
  select * into v_order from public.store_orders where reference = p_reference for update;
  if not found then return 'unknown'; end if;
  if v_order.paid_at is not null then return 'already'; end if;
  if p_verified ->> 'status' is distinct from 'success' then return 'not_paid'; end if;
  if p_verified ->> 'reference' is distinct from p_reference or p_verified ->> 'currency' is distinct from 'NGN'
     or coalesce((p_verified ->> 'amount')::bigint, 0) <> v_order.total_kobo then
    update public.store_orders set note = 'Paystack''s amount doesn''t match this order. Check it there before doing anything.' where id = v_order.id;
    return 'mismatch';
  end if;
  -- Paid after its 45 minutes: take the stock again if it's still there. If not, a person has to decide.
  if not v_order.holds_stock then
    perform 1 from public.store_variants v join public.store_order_stock t on t.variant_id = v.id where t.order_id = v_order.id order by v.id for update of v;
    v_short := exists (select 1 from public.store_order_stock t join public.store_variants v on v.id = t.variant_id where t.order_id = v_order.id and v.stock < t.quantity);
    if not v_short then
      update public.store_variants v set stock = v.stock - t.quantity from public.store_order_stock t where t.order_id = v_order.id and v.id = t.variant_id;
    end if;
  end if;
  update public.store_orders set status = 'paid', paid_at = coalesce((p_verified ->> 'paid_at')::timestamptz, private.rules_now()), paystack_id = (p_verified ->> 'id')::bigint,
      holds_stock = not v_short,
      note = case when v_short then 'Paid after it was let go, and something in it has sold out since. Refund it, or send it when there''s more.' end
   where id = v_order.id;
  return case when v_short then 'paid_sold_out' else 'applied' end;
end;
$function$;
