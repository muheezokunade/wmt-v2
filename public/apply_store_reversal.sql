-- public.apply_store_reversal(p_reference text, p_kind text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION public.apply_store_reversal(p_reference text, p_kind text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_order public.store_orders;
begin
  select * into v_order from public.store_orders where reference = p_reference for update;
  if not found then return 'unknown'; end if;
  if v_order.status = 'refunded' then return 'already'; end if;
  update public.store_orders set status = 'refunded', note = case when p_kind = 'chargeback' then 'The buyer''s bank took the money back.' else note end where id = v_order.id;
  -- Not sent yet: it's still on the shelf. Sent: whoever gets it back adds it by hand.
  if v_order.status in ('pending', 'paid', 'packed') then perform private.store_give_back(v_order.id); end if;
  return 'applied';
end;
$function$;
