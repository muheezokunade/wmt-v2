-- private.trial_payments()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270203090000_trial.sql
--   20270221124000_f20_reminder_currency.sql
--   20270221540000_mt05_platform_console.sql
--   20270222255000_free_days.sql
--   20270222450000_true_reminders.sql
--   20270222640000_refund_told.sql
--   20270222730000_notices_wait.sql

CREATE OR REPLACE FUNCTION private.trial_payments()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s record;
  v_now timestamptz := private.rules_now();
  v_count integer := 0;
  v_fee text;
  v_end text;
  v_name text;
begin
  for s in
    select x.*, p.amount_kobo, p.currency, private.member_time_zone(x.space_id, x.user_id) as tz
      from public.subscriptions x
      join public.member_plans p on p.id = x.plan_id
     where x.status = 'trialing' and x.trial_ends_at is not null
       and (x.trial_ends_at <= v_now
            or v_now >= (((x.trial_ends_at at time zone private.member_time_zone(x.space_id, x.user_id))::date - 2) + time '09:00')
                          at time zone private.member_time_zone(x.space_id, x.user_id))
     for update of x
  loop
    v_name := (select name from public.spaces where id = s.space_id);
    v_fee := private.money_text(s.amount_kobo, s.currency);
    v_end := to_char(s.trial_ends_at at time zone s.tz, 'FMDay FMDD FMMonth');
    if s.trial_ends_at > v_now then
      perform private.queue_notification(s.space_id, s.user_id, 'system',
        case when s.under_notice then v_name || ' is free for you until ' || v_end else 'Your free trial ends ' || v_end end,
        case when s.under_notice then 'After that it’s ' || v_fee || ' a month. Pay or leave from Membership: you’re never charged unless you pay.'
             else 'Pay ' || v_fee || ' from Membership to keep going. You keep your free days: your paid month starts when they end.' end,
        '/you/membership', 'trial-pay:' || s.id, false);
    else
      update public.subscriptions
         set status = 'past_due', grace_ends_at = s.trial_ends_at + interval '5 days', next_charge_at = null
       where id = s.id;
      perform private.queue_notification(s.space_id, s.user_id, 'system',
        case when s.under_notice then v_name || ' isn’t free any more' else 'Your free trial has ended' end,
        'Pay ' || v_fee || ' on your Membership page by '
          || lower(to_char((s.trial_ends_at + interval '5 days') at time zone s.tz, 'FMHH12am'))
          || to_char((s.trial_ends_at + interval '5 days') at time zone s.tz, ' FMDay FMDD FMMonth') || ' to keep ticking.', '/you/membership', 'trial-ended:' || s.id, true);
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (s.space_id, null, 'subscription.trial_ended', 'subscriptions', s.id,
              jsonb_build_object('grace_ends_at', s.trial_ends_at + interval '5 days'));
      v_count := v_count + 1;
    end if;
  end loop;
  -- TRUE-REMINDERS: the last day to pay, after free days or a renewal that didn't go through. From 9am, once.
  for s in
    select x.id, x.space_id, x.user_id, p.amount_kobo, p.currency, x.grace_ends_at,
           private.member_time_zone(x.space_id, x.user_id) as tz
      from public.subscriptions x
      join public.member_plans p on p.id = x.plan_id
     where x.status = 'past_due' and x.refunded_kobo is null and x.grace_ends_at > v_now and x.grace_ends_at <= v_now + interval '14 hours'
  loop
    continue when (v_now at time zone s.tz)::time < time '09:00';
    perform private.queue_notification(s.space_id, s.user_id, 'system', 'Last day to pay',
      'Pay ' || private.money_text(s.amount_kobo, s.currency) || ' on your Membership page by '
        || lower(to_char(s.grace_ends_at at time zone s.tz, 'FMHH12am'))
        || case when (s.grace_ends_at at time zone s.tz)::date = (v_now at time zone s.tz)::date then ' today. If not, ' else ' tomorrow. If not, ' end
        || case when not private.counts_on(s.space_id, s.user_id, (s.grace_ends_at at time zone s.tz)::date) then ''
                when (s.grace_ends_at at time zone s.tz)::date = (v_now at time zone s.tz)::date then 'today is missed and '
                else 'that day is missed and ' end
        || 'ticking is paused until you pay.',
      '/you/membership', 'grace-last:' || s.id || ':' || s.grace_ends_at::date, true);
  end loop;
  return v_count;
end;
$function$;
