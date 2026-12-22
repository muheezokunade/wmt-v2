-- public.save_checkout_access(p_reference text, p_access_code text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221280000_a05_one_checkout.sql

CREATE OR REPLACE FUNCTION public.save_checkout_access(p_reference text, p_access_code text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  insert into private.checkout_access (payment_id, access_code)
  select p.id, p_access_code from public.payments p
   where p.reference = p_reference and p.status = 'pending'
  on conflict (payment_id) do update set access_code = excluded.access_code, saved_at = now();
$function$;
