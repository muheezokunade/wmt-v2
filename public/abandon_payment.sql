-- public.abandon_payment(p_reference text, p_reason text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270106090000_checkout.sql

CREATE OR REPLACE FUNCTION public.abandon_payment(p_reference text, p_reason text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with p as (
    update public.payments set status = 'abandoned', gateway_response = left(p_reason, 200)
     where reference = p_reference and status = 'pending'
    returning invoice_id
  )
  update public.invoices i set status = 'void' from p where i.id = p.invoice_id and i.status = 'open';
$function$;
