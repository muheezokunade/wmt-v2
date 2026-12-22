-- public.drop_store_order(p_reference text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION public.drop_store_order(p_reference text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_id uuid;
begin
  update public.store_orders set status = 'cancelled', note = 'The payment couldn''t be started.' where reference = p_reference and status = 'pending' returning id into v_id;
  if v_id is not null then perform private.store_give_back(v_id); end if;
end;
$function$;
