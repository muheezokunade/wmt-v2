-- public.tidy_store_orders()
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION public.tidy_store_orders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; n integer := 0;
begin
  for r in select id from public.store_orders where status = 'pending' and hold_until <= private.rules_now() and checked_at is not null and checked_at > hold_until order by id for update skip locked loop
    update public.store_orders set status = 'cancelled', note = 'Nobody paid for this within 45 minutes.' where id = r.id;
    perform private.store_give_back(r.id);
    n := n + 1;
  end loop;
  update public.store_orders set buyer = null where status = 'cancelled' and paid_at is null and buyer is not null and placed_at < private.rules_now() - interval '7 days';
  return n;
end;
$function$;
