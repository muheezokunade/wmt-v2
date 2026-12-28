-- PAID-UP-TO, the notice (Reviewer, #830 28 Dec 01:43): "Your payment arrived. You're paid up to …" took a day off the end of
-- the paid time, which is right for a month ending at midnight and a day short for one ending at a lock: someone who paid on
-- their last free day is paid to 11pm on 10 February and was told "9 February".
--
-- The rule, in one place: the last paid day is the latest day whose lock the paid time reaches, by the group's own lock and the
-- member's own time zone (private.lock_at, so a lock at or before 2am closes the day before). Midnight on 1 January: 31 December.
-- 11pm on 10 February with an 11pm lock: 10 February. 2pm on 3 February: 2 February.
-- The page says the same with paidUpTo in src/lib/membershipWords.ts; change both together (tests: late_payment_paid_up_to here,
-- PAID-UP-TO in src/lib/membershipWords.test.ts).
-- Undo: scripts/oneoff/2027-01-late-payment-paid-up-to-undo.sql.

create function private.last_paid_day(p_space uuid, p_user uuid, p_until timestamptz)
returns date
language sql
stable security definer
set search_path = ''
as $$
  select case when private.lock_at(p_space, p_user, x.d) <= p_until then x.d
              when private.lock_at(p_space, p_user, x.d - 1) <= p_until then x.d - 1
              else x.d - 2 end
    from (select (p_until at time zone private.member_time_zone(p_space, p_user))::date as d) x
$$;
revoke all on function private.last_paid_day(uuid, uuid, timestamptz) from public, anon, authenticated;

create or replace function private.say_late_payment(p_payment public.payments, p_until timestamptz)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_last date;
begin
  if private.rules_now() - p_payment.created_at <= interval '30 minutes' then return; end if;
  -- The last day they've paid for, as Membership says it (paidUpTo in src/lib/membershipWords.ts). Worked out here, not in
  -- declare, so an error in it is caught below and never undoes the payment (Reviewer, #830 28 Dec 07:57).
  v_last := private.last_paid_day(p_payment.space_id, p_payment.user_id, p_until);
  perform private.queue_notification(p_payment.space_id, p_payment.user_id, 'system', 'Your payment arrived',
    'You''re paid up to ' || to_char(v_last, case when p_until > private.rules_now() + interval '11 months' then 'FMDD FMMonth YYYY' else 'FMDD FMMonth' end) || '.',
    '/you/membership', 'payment-late:' || p_payment.id);
exception when others then
  -- This runs inside the payment itself, and a notice must never undo one.
  -- The code only: an error's own words can carry a member's details into a log.
  raise warning 'PAY-LATE: no notice for payment %: %', p_payment.id, sqlstate;
end;
$$;
