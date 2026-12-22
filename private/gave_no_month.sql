-- private.gave_no_month(p_payment uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221410000_f18_12_duplicate_checkout.sql

CREATE OR REPLACE FUNCTION private.gave_no_month(p_payment uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.audit_log a
                  where a.target_id = p_payment and a.action in ('payment.after_cancel', 'payment.duplicate'))
     and not exists (select 1 from public.audit_log a where a.target_id = p_payment and a.action = 'payment.duplicate_kept')
$function$;
