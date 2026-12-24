-- private.say_late_payment(p_payment payments, p_until timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222540000_late_payment_arrived.sql

CREATE OR REPLACE FUNCTION private.say_late_payment(p_payment payments, p_until timestamp with time zone)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  -- The last day they've paid for, as Membership says it (paidUpTo in src/lib/membershipWords.ts), in their own time zone.
  v_last timestamp := (p_until at time zone private.member_time_zone(p_payment.space_id, p_payment.user_id)) - interval '1 day';
begin
  if private.rules_now() - p_payment.created_at <= interval '30 minutes' then return; end if;
  perform private.queue_notification(p_payment.space_id, p_payment.user_id, 'system', 'Your payment arrived',
    'You''re paid up to ' || to_char(v_last, case when p_until > private.rules_now() + interval '11 months' then 'FMDD FMMonth YYYY' else 'FMDD FMMonth' end) || '.',
    '/you/membership', 'payment-late:' || p_payment.id);
exception when others then
  -- This runs inside the payment itself, and a notice must never undo one.
  -- The code only: an error's own words can carry a member's details into a log.
  raise warning 'PAY-LATE: no notice for payment %: %', p_payment.id, sqlstate;
end;
$function$;
