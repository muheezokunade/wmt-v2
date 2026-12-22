-- public.pending_payments_to_verify(p_limit integer)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270220106000_pending_payment_sweep.sql

CREATE OR REPLACE FUNCTION public.pending_payments_to_verify(p_limit integer DEFAULT 20)
 RETURNS TABLE(reference text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.reference from public.payments p
   where p.status = 'pending'
     and p.created_at <= private.rules_now() - interval '2 minutes'
     and p.created_at > private.rules_now() - interval '30 minutes'
   order by p.created_at desc
   limit least(greatest(coalesce(p_limit, 20), 1), 50)
$function$;
