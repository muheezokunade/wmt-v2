-- private.refund_told()
-- Can run it: only other database functions
-- Trigger: refund_told on audit_log
-- Migrations that create or patch it:
--   20270222640000_refund_told.sql

CREATE OR REPLACE FUNCTION private.refund_told()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.payments;
begin
  select * into p from public.payments where id = new.target_id;
  if p.kind = 'membership' and (new.details ->> 'full')::boolean then
    -- apply_payment_reversal ends the period at this moment only when nothing paid is left.
    update public.subscriptions s set refunded_kobo = p.amount_kobo
     where s.space_id = p.space_id and s.user_id = p.user_id and s.status = 'past_due' and s.current_period_end = private.rules_now();
  end if;
  perform private.queue_notification(p.space_id, p.user_id, 'system', 'Your refund is on its way',
    private.money_text((new.details ->> 'amount_kobo')::bigint, p.currency) || ' has been sent back. It can take 3 to 10 working days.',
    '/you/membership', 'refund:' || p.id || ':' || (new.details ->> 'refunded_before_kobo'));
  return null;
exception when others then
  -- This runs inside the refund itself, and a notice must never undo one. The code only.
  raise warning 'REFUND-TOLD: no notice for payment %: %', new.target_id, sqlstate;
  return null;
end;
$function$;
