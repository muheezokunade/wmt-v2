-- public.record_payment_dispute(p_reference text, p_status text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270117090000_payment_reversals.sql

CREATE OR REPLACE FUNCTION public.record_payment_dispute(p_reference text, p_status text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.payments;
begin
  select * into p from public.payments where reference = p_reference;
  if p.id is null then return 'unknown'; end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p.space_id, null, 'payment.dispute', 'payments', p.id,
          jsonb_build_object('reference', p_reference, 'status', left(coalesce(p_status, ''), 60)));
  return 'applied';
end;
$function$;
