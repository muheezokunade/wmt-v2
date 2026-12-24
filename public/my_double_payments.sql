-- public.my_double_payments(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222410000_late_payments.sql
--   20270222460000_marked_by_hand.sql

CREATE OR REPLACE FUNCTION public.my_double_payments(p_space uuid)
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select p.id from public.payments p
   where p.space_id = p_space and p.user_id = private.current_user_id() and p.status = 'success'
     and exists (select 1 from public.audit_log a where a.target_id = p.id and a.action = 'payment.duplicate'
                    and not exists (select 1 from public.payments o where o.reference = a.details ->> 'other_reference' and o.recorded_manually))
     and not exists (select 1 from public.audit_log a where a.target_id = p.id and a.action = 'payment.duplicate_kept')
$function$;
