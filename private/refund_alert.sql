-- private.refund_alert()
-- Can run it: only other database functions
-- Trigger: refund_alert on audit_log
-- Migrations that create or patch it:
--   20270222590000_refund_alert.sql

CREATE OR REPLACE FUNCTION private.refund_alert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_check boolean := new.action = 'payment.duplicate' and exists (
    select 1 from public.payments p where p.space_id = new.space_id and p.reference = new.details ->> 'other_reference' and p.recorded_manually);
begin
  perform private.queue_notification(new.space_id, m.user_id, 'system',
    case when v_check then 'A payment to check' else 'A payment to refund' end,
    case when v_check then 'It may be the same money counted twice. Look in Payments before refunding.'
         when new.action = 'payment.duplicate' then 'Someone paid twice. Payments has the steps.'
         else 'Someone paid after cancelling. Payments has the steps.' end,
    '/admin/payments', 'refund-alert:' || new.target_id)
    from public.memberships m
   where m.space_id = new.space_id and m.role in ('owner', 'admin') and m.status = 'active';
  return null;
exception when others then
  -- This runs inside the payment itself, and a notice must never undo one. The code only: no words that could carry a name.
  raise warning 'REFUND-ALERT: no notice for payment %: %', new.target_id, sqlstate;
  return null;
end;
$function$;
