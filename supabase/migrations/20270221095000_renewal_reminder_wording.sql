-- PAY-04: the day-before reminder named "your saved card" to every member, including transfer and
-- USSD payers and members moved from the old app, who have no card to charge (beta check, 12 Dec).
-- It now names the card only when the renewal will charge one (the same test claim_renewals uses:
-- a reusable authorization, not disabled, with a billing email); everyone else is asked to pay
-- from Membership. Same members, same time, same dedupe key.
create or replace function private.renewal_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
  n integer := 0;
  v_fee text;
begin
  for r in select s.*, p.amount_kobo, m.last4,
                  (m.authorization_code is not null and coalesce(m.reusable, false) and m.disabled_at is null
                   and c.email is not null) as by_card
             from public.subscriptions s
             join public.member_plans p on p.id = s.plan_id
             left join public.payment_methods m on m.id = s.payment_method_id
             left join public.billing_customers c on c.space_id = s.space_id and c.user_id = s.user_id
            where s.status = 'active' and not s.cancel_at_period_end and s.next_charge_at is not null
              and s.next_charge_at > private.rules_now() + interval '12 hours'
              and s.next_charge_at <= private.rules_now() + interval '36 hours' loop
    v_fee := '₦' || to_char(r.amount_kobo / 100, 'FM999,999,990');
    if r.by_card then
      perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your membership renews tomorrow',
        v_fee || ' from your card' || coalesce(' ending ' || r.last4, '') || '. To use another card, change it in Membership.',
        '/you/membership', 'renewal-reminder:' || r.id || ':' || (r.next_charge_at at time zone 'Africa/Lagos')::date);
    else
      perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your membership is due tomorrow',
        'Pay ' || v_fee || ' from Membership to keep ticking.',
        '/you/membership', 'renewal-reminder:' || r.id || ':' || (r.next_charge_at at time zone 'Africa/Lagos')::date);
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke execute on function private.renewal_reminders() from public, anon, authenticated;
