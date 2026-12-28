-- private.renewal_reminders()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270120090000_renewals.sql
--   20270221095000_renewal_reminder_wording.sql
--   20270221124000_f20_reminder_currency.sql
--   20270221141000_ap08_producers.sql
--   20270221570000_plans01_long_plans.sql
--   20270221620000_aud2_09_long_plan_week_notice.sql
--   20270221910000_renewal_reminders_paging.sql
--   20270222115000_renewal_once.sql
--   20270222150000_closed_group_renewals.sql
--   20270222410000_late_payments.sql
--   20270222720000_due_day.sql
--   20270222950000_fee_words.sql

CREATE OR REPLACE FUNCTION private.renewal_reminders()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  n integer := 0;
  v_fee text;
begin
  for r in select s.*, p.amount_kobo, p.currency, m.last4, (make_date(m.exp_year, m.exp_month, 1) + interval '1 month' <= s.next_charge_at) as card_over,
                  private.member_time_zone(s.space_id, s.user_id) as tz,
                  (m.authorization_code is not null and coalesce(m.reusable, false) and m.disabled_at is null
                   and c.email is not null) as by_card
             from public.subscriptions s join private.producer_page('renewal') page on page.source_id = s.id
             join public.member_plans p on p.id = coalesce(case when public.feature_enabled('long_plans', s.space_id) then s.next_plan_id end, s.plan_id)
             left join public.payment_methods m on m.id = s.payment_method_id
             left join public.billing_customers c on c.space_id = s.space_id and c.user_id = s.user_id
            where s.status = 'active' and not s.cancel_at_period_end and s.next_charge_at is not null
              and exists (select 1 from public.spaces sp where sp.id = s.space_id and sp.status = 'active')
              and exists (select 1 from public.memberships am where am.space_id = s.space_id and am.user_id = s.user_id and am.status = 'active')
              and s.next_charge_at > private.rules_now() + interval '12 hours'
              and s.next_charge_at <= private.rules_now() + interval '36 hours' loop
    v_fee := private.money_text(r.amount_kobo, r.currency);
    if r.by_card then
      perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your membership renews on ' || to_char(r.next_charge_at at time zone r.tz, 'FMDay FMDD FMMonth'),
        v_fee || ' from your card' || coalesce(' ending ' || r.last4, '') || case when r.card_over then ', but it has expired. Change it in Membership.' else '. To use another card, change it in Membership.' end,
        '/you/membership', 'renewal-reminder:' || r.id || ':' || (r.next_charge_at at time zone r.tz)::date);
    else
      perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your next month starts ' || to_char(r.next_charge_at at time zone r.tz, 'FMDay FMDD FMMonth'),
        'Pay ' || v_fee || ' from Membership by ' || private.deadline_words(r.space_id, r.user_id, private.fee_deadline(r.space_id, r.user_id, r.next_charge_at))
          || ' to keep ticking.',
        '/you/membership', 'renewal-reminder:' || r.id || ':' || (r.next_charge_at at time zone r.tz)::date);
    end if;
    n := n + 1;
  end loop;

  -- AUD2-09: a 3, 6 or 12-month plan also gets a week's notice, so a N50,000 charge is never a surprise. The plan
  -- charged is the one the renewal uses (her move to a longer one counts only while long_plans is on). Hourly job,
  -- a day-wide window and one message per renewal date: she gets it once, about 7 days before.
  for r in select s.*, p.amount_kobo, p.currency, p.interval_months, m.last4, (make_date(m.exp_year, m.exp_month, 1) + interval '1 month' <= s.next_charge_at) as card_over,
                  private.member_time_zone(s.space_id, s.user_id) as tz,
                  (m.authorization_code is not null and coalesce(m.reusable, false) and m.disabled_at is null
                   and c.email is not null) as by_card
             from public.subscriptions s
             join public.member_plans p on p.id = coalesce(case when public.feature_enabled('long_plans', s.space_id) then s.next_plan_id end, s.plan_id)
             left join public.payment_methods m on m.id = s.payment_method_id
             left join public.billing_customers c on c.space_id = s.space_id and c.user_id = s.user_id
            where s.status = 'active' and not s.cancel_at_period_end and s.next_charge_at is not null
              and exists (select 1 from public.spaces sp where sp.id = s.space_id and sp.status = 'active')
              and exists (select 1 from public.memberships am where am.space_id = s.space_id and am.user_id = s.user_id and am.status = 'active')
              and p.interval_months > 1
              and s.next_charge_at > private.rules_now() + interval '6 days 12 hours'
              and s.next_charge_at <= private.rules_now() + interval '7 days 12 hours' loop
    v_fee := private.money_text(r.amount_kobo, r.currency);
    if r.by_card then
      perform private.queue_notification(r.space_id, r.user_id, 'system',
        'Your ' || r.interval_months || '-month membership renews in 7 days',
        v_fee || ' from your card' || coalesce(' ending ' || r.last4, '') || ' on ' || to_char(r.next_charge_at at time zone r.tz, 'FMDD Mon')
          || '. To change your card, or to cancel, open Membership.',
        '/you/membership', 'renewal-week:' || r.id || ':' || (r.next_charge_at at time zone r.tz)::date);
    else
      perform private.queue_notification(r.space_id, r.user_id, 'system',
        'Your ' || r.interval_months || ' months renew on ' || to_char(r.next_charge_at at time zone r.tz, 'FMDay FMDD FMMonth'),
        'Pay ' || v_fee || ' from Membership by ' || private.deadline_words(r.space_id, r.user_id, private.fee_deadline(r.space_id, r.user_id, r.next_charge_at))
          || ' to keep ticking.',
        '/you/membership', 'renewal-week:' || r.id || ':' || (r.next_charge_at at time zone r.tz)::date);
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$function$;
