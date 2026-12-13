-- F-20 / F-12 (#273, #265): trial and renewal reminders for a Space that isn't WMT. Test keys and local
-- tests only; no amount changes for anyone.
--
-- 1. private.money_text writes an amount in its own currency: "₦5,000", "$10.50", "PKR 1,500".
-- 2. Trial and renewal reminders show the plan's own currency, not always "₦".
-- 3. The renewal reminder's dedupe key uses the member's own date (their Space's zone, or theirs when
--    the Space uses member time zones), not Lagos's. For WMT, which is on Lagos time, nothing changes.
--
-- Selling in more than one currency (one Paystack account per environment) is out of scope: F-12.

-- 1. "₦5,000", "$10.50", "PKR 1,500": an amount in minor units (kobo, cents) with its currency.
create function private.money_text(p_minor bigint, p_currency text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case upper(coalesce(p_currency, 'NGN'))
           when 'NGN' then '₦' when 'USD' then '$' when 'GBP' then '£' when 'EUR' then '€'
           else upper(p_currency) || ' ' end
      || case when p_minor % 100 = 0 then to_char(p_minor / 100, 'FM999,999,999,990')
              else to_char(p_minor / 100.0, 'FM999,999,999,990.00') end
$$;

-- 2. Trial reminders in the plan's currency (otherwise as 20270203090000_trial.sql) ----------------
create or replace function private.trial_payments()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  s record;
  v_now timestamptz := private.rules_now();
  v_count integer := 0;
  v_fee text;
  v_end text;
begin
  for s in
    select x.*, p.amount_kobo, p.currency, private.member_time_zone(x.space_id, x.user_id) as tz
      from public.subscriptions x
      join public.member_plans p on p.id = x.plan_id
     where x.status = 'trialing' and x.trial_ends_at is not null and x.trial_ends_at - interval '3 days' <= v_now
     for update of x
  loop
    v_fee := private.money_text(s.amount_kobo, s.currency);
    v_end := to_char(s.trial_ends_at at time zone s.tz, 'FMDay FMDD FMMonth');
    if s.trial_ends_at > v_now then
      perform private.queue_notification(s.space_id, s.user_id, 'system', 'Your free trial ends ' || v_end,
        'Pay ' || v_fee || ' from Membership to keep going. Your membership then renews on the day you pay.',
        '/you/membership', 'trial-pay:' || s.id, false);
    else
      update public.subscriptions
         set status = 'past_due', grace_ends_at = s.trial_ends_at + interval '5 days', next_charge_at = null
       where id = s.id;
      perform private.queue_notification(s.space_id, s.user_id, 'system', 'Your free trial has ended',
        'Pay ' || v_fee || ' from Membership within 5 days to keep ticking.', '/you/membership', 'trial-ended:' || s.id, true);
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (s.space_id, null, 'subscription.trial_ended', 'subscriptions', s.id,
              jsonb_build_object('grace_ends_at', s.trial_ends_at + interval '5 days'));
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

-- 2 and 3. Renewal reminders in the plan's currency, keyed by the member's date (otherwise as
-- 20270221095000_renewal_reminder_wording.sql) -------------------------------------------------------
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
  for r in select s.*, p.amount_kobo, p.currency, m.last4,
                  private.member_time_zone(s.space_id, s.user_id) as tz,
                  (m.authorization_code is not null and coalesce(m.reusable, false) and m.disabled_at is null
                   and c.email is not null) as by_card
             from public.subscriptions s
             join public.member_plans p on p.id = s.plan_id
             left join public.payment_methods m on m.id = s.payment_method_id
             left join public.billing_customers c on c.space_id = s.space_id and c.user_id = s.user_id
            where s.status = 'active' and not s.cancel_at_period_end and s.next_charge_at is not null
              and s.next_charge_at > private.rules_now() + interval '12 hours'
              and s.next_charge_at <= private.rules_now() + interval '36 hours' loop
    v_fee := private.money_text(r.amount_kobo, r.currency);
    if r.by_card then
      perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your membership renews tomorrow',
        v_fee || ' from your card' || coalesce(' ending ' || r.last4, '') || '. To use another card, change it in Membership.',
        '/you/membership', 'renewal-reminder:' || r.id || ':' || (r.next_charge_at at time zone r.tz)::date);
    else
      perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your membership is due tomorrow',
        'Pay ' || v_fee || ' from Membership to keep ticking.',
        '/you/membership', 'renewal-reminder:' || r.id || ':' || (r.next_charge_at at time zone r.tz)::date);
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke execute on function private.money_text(bigint, text), private.trial_payments(), private.renewal_reminders()
  from public, anon, authenticated;
