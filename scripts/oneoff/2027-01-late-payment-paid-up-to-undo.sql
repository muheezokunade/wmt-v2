-- Undo PAID-UP-TO, the notice (20270222997850), by itself: say_late_payment back to 540000's words ("a day off the end"),
-- with its date worked out in the body so an error can't undo a payment; refund_alert back to 590000's; and last_paid_day gone.
-- Run with psql -v ON_ERROR_STOP=1 -1 -f. Afterwards remove the migration's row from supabase_migrations.schema_migrations.
create or replace function private.say_late_payment(p_payment public.payments, p_until timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last timestamp;
begin
  if private.rules_now() - p_payment.created_at <= interval '30 minutes' then return; end if;
  -- The last day they've paid for, as Membership says it (paidUpTo in src/lib/membershipWords.ts), in their own time zone.
  -- Worked out in the body, not in declare, so an error here can't undo the payment (Reviewer, #830 28 Dec 07:57).
  v_last := (p_until at time zone private.member_time_zone(p_payment.space_id, p_payment.user_id)) - interval '1 day';
  perform private.queue_notification(p_payment.space_id, p_payment.user_id, 'system', 'Your payment arrived',
    'You''re paid up to ' || to_char(v_last, case when p_until > private.rules_now() + interval '11 months' then 'FMDD FMMonth YYYY' else 'FMDD FMMonth' end) || '.',
    '/you/membership', 'payment-late:' || p_payment.id);
exception when others then
  -- This runs inside the payment itself, and a notice must never undo one.
  -- The code only: an error's own words can carry a member's details into a log.
  raise warning 'PAY-LATE: no notice for payment %: %', p_payment.id, sqlstate;
end;
$$;
drop function private.last_paid_day(uuid, uuid, timestamptz);
-- refund_alert as 590000 made it (its v_check in declare).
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
