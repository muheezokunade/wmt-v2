-- public.claim_store_orders(p_limit integer)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION public.claim_store_orders(p_limit integer DEFAULT 10)
 RETURNS TABLE(reference text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  return query
  with due as (
    select o.id from public.store_orders o
     where o.paid_at is null and (o.status = 'pending' or (o.status = 'cancelled' and o.placed_at > private.rules_now() - interval '1 day'))
       and o.placed_at < private.rules_now() - interval '2 minutes'
       and coalesce(o.checked_at, '-infinity') < private.rules_now() - case when o.placed_at > private.rules_now() - interval '1 hour' then interval '2 minutes' else interval '1 hour' end
     order by o.checked_at nulls first, o.placed_at limit greatest(1, least(coalesce(p_limit, 10), 20)) for update skip locked
  )
  update public.store_orders o set checked_at = private.rules_now() from due where o.id = due.id returning o.reference;
end;
$function$;
