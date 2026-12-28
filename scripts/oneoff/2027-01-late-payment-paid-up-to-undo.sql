-- Undo PAID-UP-TO, the notice (20270222997850), by itself: say_late_payment as 540000 made it, and last_paid_day gone.
-- Run with psql -v ON_ERROR_STOP=1 -1 -f. Afterwards remove the migration's row from supabase_migrations.schema_migrations.
create or replace function private.say_late_payment(p_payment public.payments, p_until timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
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
$$;
drop function private.last_paid_day(uuid, uuid, timestamptz);
