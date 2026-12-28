-- UNDO MONDAY (#908): takes 20270222960000 back to 20270222920000, newest first, to what main 3d8af00c has.
-- Run as one transaction on the database those five updates went into. It changes functions, grants, two triggers and one
-- policy, and deletes nothing that members, admins or owners did.
--
-- What stays behind, and what those people see after it:
--   * private.fee_free (930000) keeps its rows: who pays no fee, since when, the reason and who set it. Nothing reads it any
--     more, so those members are treated like everyone else again: their fee notices and renewals work as on main. Their
--     subscriptions are not changed by this file. Before running it, an owner should list them (the query at the end) and
--     decide what to do about each one's next payment.
--   * memberships.solo_since (920000) stays. Nothing reads it, so a member made solo shows as having no family, as on main,
--     and an admin can put them in one. Pairs without a family stay in buddy_pairs (family_id stays nullable, with its
--     check and its two indexes), and family_nudges.family_id stays nullable too; under main's policy only admins can read those pairs, so the two members don't see each
--     other's day until an admin pairs them inside a family.
--   * subscriptions.unpaid_since (940000) stays, unused.
--   * 950000 (fee words) and 960000 (donation day) changed only functions, which go back below.
-- Applying the five updates again after this works (checked on a fresh database: apply, undo, apply).
begin;


-- ===== 20270222960000_donation_day =====

-- private.overdue_items(uuid,uuid,timestamp with time zone): main's body and grants.
CREATE OR REPLACE FUNCTION private.overdue_items(p_space uuid, p_user uuid, p_at timestamp with time zone)
 RETURNS SETOF miss_items
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select * from public.miss_items i
   where i.space_id = p_space and i.owner_id = p_user and i.status <> 'void'
     -- TICKS-WHILE-CHECKED: by the deadline it had at that moment.
     and coalesce((select q.due_before from private.deadlines_moved q where q.item_id = i.id and q.moved_at > p_at
                    order by q.moved_at limit 1), i.due_at) <= p_at
     -- UNDO-MISS: what an undone day asked for never blocked anything.
     and not exists (select 1 from public.missed_day_undos m
                      where m.space_id = i.space_id and m.user_id = i.member_id and m.day = i.day)
     -- TICKS-WHILE-CHECKED: a note sent on WhatsApp counts from the tap. For a moment before that rule began, it counts
     -- from an admin's confirmation (AUD2-03), so a day that closed under the old rule stays as it was.
     and coalesce(least(case when i.submitted_via = 'whatsapp'
                              and p_at < (select starts_at from private.rule_dates where rule = 'ticks_while_checked')
                             then null else i.submitted_at end,
                    i.bailed_at, i.confirmed_at), 'infinity') > p_at
     and not exists (select 1 from private.note_checks c
                      where c.item_id = i.id and c.sent_at <= p_at and p_at < c.until_at
                        and p_at >= (select starts_at from private.rule_dates where rule = 'ticks_while_checked'))
     and not (i.member_id = i.owner_id and exists (
           select 1 from public.pardon_requests r
            where r.space_id = i.space_id and r.member_id = i.member_id and r.day = i.day
              and r.created_at <= p_at and coalesce(r.decided_at, 'infinity') > p_at))
     -- D-21b: while I slept off holds the day open, what that day owes doesn't block ticking, and it
     -- can't make the day the voucher was used on missed when that day closes at the window's end
     -- (open_until is that cutoff, so the end is included here). It blocks again from the next day.
     and not exists (select 1 from public.slept_off_uses u
                      where u.space_id = i.space_id and u.user_id = i.member_id and u.day = i.day
                        and u.used_at <= p_at and p_at <= u.open_until)
  union all
  select (jsonb_populate_record(null::public.miss_items, jsonb_build_object(
           'id', s.id, 'space_id', s.space_id, 'owner_id', s.user_id, 'member_id', s.user_id,
           'day', (s.grace_ends_at at time zone 'UTC')::date, 'kind', 'donation', 'due_at', s.grace_ends_at,
           'status', 'open', 'note', 'membership fee'))).*
    from public.subscriptions s
   where s.space_id = p_space and s.user_id = p_user
     and s.status in ('past_due', 'blocked') and s.grace_ends_at is not null and s.grace_ends_at <= p_at
$function$;
revoke all on function private.overdue_items(uuid,uuid,timestamp with time zone) from public, anon, authenticated, service_role;

-- ===== 20270222950000_fee_words =====

-- public.claim_renewals(integer): main's body and grants.
CREATE OR REPLACE FUNCTION public.claim_renewals(p_limit integer DEFAULT 20)
 RETURNS TABLE(subscription_id uuid, reference text, amount_kobo bigint, currency text, email text, authorization_code text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  v_invoice uuid;
  v_ref text;
begin
  for r in
    select s.id, s.space_id, s.user_id, s.payment_method_id, s.current_period_end, s.refunded_kobo, p.id as plan_id, p.amount_kobo, p.currency,
           m.authorization_code, m.reusable, m.disabled_at, c.email
      from public.subscriptions s
      -- PLANS-01: a move to a longer plan starts with this charge.
      -- Switched off, a move already chosen is ignored (Reviewer, 18 Dec): she renews on her own plan.
      join public.member_plans p on p.id = coalesce(case when public.feature_enabled('long_plans', s.space_id) then s.next_plan_id end, s.plan_id)
      left join public.payment_methods m on m.id = s.payment_method_id
      left join public.billing_customers c on c.space_id = s.space_id and c.user_id = s.user_id
     where s.status in ('active', 'past_due') and not s.cancel_at_period_end
       -- DEACTIVATE: never while they are away.
       and not exists (select 1 from public.memberships ms where ms.space_id = s.space_id and ms.user_id = s.user_id and ms.status = 'deactivated')
       -- CLOSED-GROUP: only an open group's members are renewed.
       and exists (select 1 from public.spaces sp where sp.id = s.space_id and sp.status = 'active')
       -- PAYMENTS-CHECK: only someone who is in the group.
       and exists (select 1 from public.memberships am where am.space_id = s.space_id and am.user_id = s.user_id and am.status = 'active')
       and s.next_charge_at is not null and s.next_charge_at <= private.rules_now()
       -- A charge we started is given a day; a Popup the member opened (and maybe closed) only an hour,
       -- so an abandoned Popup no longer holds up the renewal for a whole day (audit, 6 Dec).
       and not exists (select 1 from public.payments x
                        where x.space_id = s.space_id and x.user_id = s.user_id and x.kind = 'membership'
                          and x.status = 'pending'
                          and x.created_at > private.rules_now() - case when x.reference like 'wmt\_r%' then interval '1 day' else interval '1 hour' end)
     order by s.next_charge_at
     limit p_limit
     for update of s skip locked
  loop
    -- PAYMENTS-CHECK: a checkout opening right now holds this lock (A-05); one that has just opened shows up here.
    continue when not pg_try_advisory_xact_lock(hashtextextended('a05_checkout:' || r.space_id::text || ':' || r.user_id::text, 0));
    continue when exists (select 1 from public.payments x
                           where x.space_id = r.space_id and x.user_id = r.user_id and x.kind = 'membership' and x.status = 'pending'
                             and x.created_at > private.rules_now() - case when x.reference like 'wmt\_r%' then interval '1 day' else interval '1 hour' end);
    if r.authorization_code is null or not coalesce(r.reusable, false) or r.disabled_at is not null or r.email is null then
      -- Transfer or USSD payer: the renew link, and the same grace.
      -- PAY-BETA-3 (Reviewer, 19 Dec): one plain notice, with the price and the grace; renewal_missed sends nothing more
      -- for a member with no card (never "didn't go through" when nothing was charged).
      -- REFUND-TOLD: not to someone who has just had their money back; Membership says what to do if they want to stay.
      if r.refunded_kobo is null then
        perform private.queue_notification_by_day(r.space_id, r.user_id, 'system', 'Your membership is due',
          'Pay ' || private.money_text(r.amount_kobo, r.currency) || ' from Membership within 5 days to keep ticking.',
          '/you/membership', 'renew-link:' || r.id || ':' || (r.current_period_end at time zone 'Africa/Lagos')::date, true);
      end if;
      perform private.renewal_missed(r.id, 'no reusable card: renew link sent');
      continue;
    end if;
    v_ref := 'wmt_r' || replace(gen_random_uuid()::text, '-', '');
    insert into public.invoices (space_id, user_id, subscription_id, kind, amount_kobo, currency, status, due_at, plan_id)
    values (r.space_id, r.user_id, r.id, 'membership', r.amount_kobo, r.currency, 'open', private.rules_now(), r.plan_id)
    returning id into v_invoice;
    -- created_at on the rules clock, so "pending within a day" means the same thing in tests.
    insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, kind, status, payment_method_id, created_at, plan_id)
    values (r.space_id, r.user_id, v_invoice, v_ref, r.amount_kobo, r.currency, 'membership', 'pending', r.payment_method_id, private.rules_now(), r.plan_id);
    subscription_id := r.id; reference := v_ref; amount_kobo := r.amount_kobo; currency := r.currency;
    email := r.email; authorization_code := r.authorization_code;
    return next;
  end loop;
end;
$function$;
revoke all on function public.claim_renewals(integer) from public, anon, authenticated, service_role;
grant execute on function public.claim_renewals(integer) to service_role
;

-- private.joined_priced_space(): main's body and grants.
CREATE OR REPLACE FUNCTION private.joined_priced_space()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_plan public.member_plans;
  v_id uuid;
begin
  if new.status <> 'active' or new.role in ('owner', 'admin') then return null; end if;
  if not exists (select 1 from public.spaces where id = new.space_id and priced_at is not null) then return null; end if;
  if tg_op = 'UPDATE' and old.status = 'active' then
    if old.role in ('owner', 'admin') then perform private.give_price_notice(new.space_id, new.user_id); end if;
    return null;
  end if;
  if exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.user_id and status not in ('cancelled', 'ended')) then return null; end if;
  select * into v_plan from public.member_plans where space_id = new.space_id and active order by created_at desc limit 1;
  if v_plan.id is null or v_plan.amount_kobo = 0 then return null; end if;
  if v_plan.trial_days > 0 and not exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.user_id) then return null; end if;
  insert into public.subscriptions (space_id, user_id, plan_id, status, grace_ends_at)
  values (new.space_id, new.user_id, v_plan.id, 'past_due', private.rules_now()) returning id into v_id;
  perform private.queue_notification(new.space_id, new.user_id, 'system', 'Pay to get started',
    (select name from public.spaces where id = new.space_id) || ' is ' || private.money_text(v_plan.amount_kobo, v_plan.currency) || ' a month. Pay from Membership to start ticking.',
    '/you/membership', 'join-pay:' || v_id);
  return null;
end;
$function$;
revoke all on function private.joined_priced_space() from public, anon, authenticated, service_role;

-- private.renewal_missed(uuid,text): main's body and grants.
CREATE OR REPLACE FUNCTION private.renewal_missed(p_sub uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.subscriptions;
  v_due timestamptz;
begin
  select * into s from public.subscriptions where id = p_sub for update;
  if s.id is null or s.status in ('cancelled', 'ended') then return; end if;
  -- The due date is the first missed one (kept while retrying).
  v_due := coalesce(s.grace_ends_at - interval '5 days', s.next_charge_at, private.rules_now());
  update public.subscriptions
     set status = 'past_due',
         failed_attempts = least(s.failed_attempts + 1, 10),
         grace_ends_at = v_due + interval '5 days',
         next_charge_at = case s.failed_attempts when 0 then v_due + interval '1 day'
                                                 when 1 then v_due + interval '3 days' end
   where id = s.id;
  -- PAY-BETA-3: a member with no reusable card was already told by claim_renewals that she is due (with the price);
  -- "didn't go through" is only for a card that was tried and refused.
  if s.failed_attempts = 0 and p_reason not like 'no reusable card%' then
    perform private.queue_notification_by_day(s.space_id, s.user_id, 'system', 'Your membership payment didn''t go through',
      'Renew from Membership within 5 days to keep ticking.', '/you/membership', 'renewal-failed:' || s.id || ':' || v_due::date, true);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (s.space_id, null, 'subscription.renewal_missed', 'subscriptions', s.id,
          jsonb_build_object('attempt', s.failed_attempts + 1, 'reason', left(p_reason, 200)));
end;
$function$;
revoke all on function private.renewal_missed(uuid,text) from public, anon, authenticated, service_role;

-- private.renewal_reminders(): main's body and grants.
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
      perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your membership is due on ' || to_char(r.next_charge_at at time zone r.tz, 'FMDay FMDD FMMonth'),
        'Pay ' || v_fee || ' from Membership to keep ticking.',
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
        'Your ' || r.interval_months || '-month membership is due in 7 days',
        'Pay ' || v_fee || ' from Membership by ' || to_char(r.next_charge_at at time zone r.tz, 'FMDD Mon') || ' to keep ticking.',
        '/you/membership', 'renewal-week:' || r.id || ':' || (r.next_charge_at at time zone r.tz)::date);
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$function$;
revoke all on function private.renewal_reminders() from public, anon, authenticated, service_role;

-- private.trial_payments(): main's body and grants.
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
revoke all on function private.trial_payments() from public, anon, authenticated, service_role;
drop function if exists private.deadline_words(uuid,uuid,timestamp with time zone);
drop function if exists private.fee_deadline(uuid,uuid,timestamp with time zone);
drop function if exists private.paused_by_more_than_fee(uuid,uuid);

-- ===== 20270222940000_fee_deadline =====

-- public.admin_mark_membership_paid(uuid,uuid,text,bigint): main's body and grants.
CREATE OR REPLACE FUNCTION public.admin_mark_membership_paid(p_space uuid, p_user uuid, p_reference text, p_expected_kobo bigint DEFAULT NULL::bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_reference text := btrim(p_reference);
  v_now timestamptz := private.rules_now();
  v_sub public.subscriptions;
  v_plan public.member_plans;
  v_payment public.payments;
  v_invoice uuid;
  v_start timestamptz;
  v_end timestamptz;
begin
  if not private.has_role(p_space, '{owner}') then raise exception 'owner_required' using errcode = '42501'; end if;
  if v_reference is null or v_reference !~ '^[A-Za-z0-9][A-Za-z0-9._:/-]{5,99}$' then
    raise exception 'payment_reference_required' using errcode = '22023';
  end if;
  if private.leaving_for_good(p_user) then raise exception 'member_unavailable' using errcode = '22023'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active' for no key update;
  if not found then raise exception 'member_unavailable' using errcode = '22023'; end if;
  select * into v_payment from public.payments where reference = v_reference;
  if found then
    if v_payment.recorded_manually and v_payment.space_id = p_space and v_payment.user_id = p_user then return; end if;
    raise exception 'payment_reference_in_use' using errcode = '22023';
  end if;

  select * into v_sub from public.subscriptions where space_id = p_space and user_id = p_user
    and status not in ('ended', 'cancelled') for update;
  if v_sub.cancel_at_period_end or private.days_left_after_cancel(p_space, p_user) then raise exception 'membership_cancel_pending' using errcode = '22023'; end if;
  if v_sub.id is not null then
    -- PLANS-01 (Reviewer): switched off, a move already chosen is ignored and her own plan is charged.
    select * into v_plan from public.member_plans where id = coalesce(case when public.feature_enabled('long_plans', v_sub.space_id) then v_sub.next_plan_id end, v_sub.plan_id);
  else
    select * into v_plan from public.member_plans where space_id = p_space and active order by created_at, id limit 1;
  end if;
  if v_plan.id is null or v_plan.amount_kobo <= 0 then raise exception 'membership_plan_unavailable' using errcode = '22023'; end if;
  if p_expected_kobo is not null and p_expected_kobo <> v_plan.amount_kobo then
    raise exception 'amount_changed' using errcode = 'P0001';
  end if;
  if v_sub.id is null then
    insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at, free_waits)
    select p_space, p_user, v_plan.id, 'active', f, f is not null from private.newcomer_free_until(p_space, p_user) f returning * into v_sub;
  end if;
  v_start := greatest(v_now, v_sub.current_period_end, private.trial_end(v_sub));   -- FREE-DAYS
  v_end := v_start + make_interval(months => v_plan.interval_months);
  insert into public.invoices (space_id, user_id, subscription_id, amount_kobo, currency, period_start, period_end, status, due_at, paid_at, plan_id)
    values (p_space, p_user, v_sub.id, v_plan.amount_kobo, v_plan.currency, v_start, v_end, 'paid', v_now, v_now, v_plan.id)
    returning id into v_invoice;
  insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, status, channel,
    paid_at, verified_at, recorded_manually, plan_id)
    values (p_space, p_user, v_invoice, v_reference, v_plan.amount_kobo, v_plan.currency, 'success', 'other', v_now, v_now, true, v_plan.id)
    returning * into v_payment;
  update public.subscriptions set status = 'active', current_period_start = v_start, current_period_end = v_end,
    next_charge_at = v_end, failed_attempts = 0, grace_ends_at = null, trial_ends_at = null, free_until = case when private.trial_end(v_sub) > v_now then v_start else free_until end,
    plan_id = v_plan.id, next_plan_id = case when next_plan_id = v_plan.id then null else next_plan_id end where id = v_sub.id;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'payment.marked_paid', 'payments', v_payment.id,
    jsonb_build_object('member_id', p_user, 'reference', v_reference, 'amount_kobo', v_plan.amount_kobo));
end $function$;
revoke all on function public.admin_mark_membership_paid(uuid,uuid,text,bigint) from public, anon, authenticated, service_role;
grant execute on function public.admin_mark_membership_paid(uuid,uuid,text,bigint) to authenticated, service_role
;

-- public.apply_payment_reversal(text,text,bigint,bigint): main's body and grants.
CREATE OR REPLACE FUNCTION public.apply_payment_reversal(p_reference text, p_kind text, p_amount_kobo bigint, p_refund_id bigint DEFAULT NULL::bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.payments;
  v_sub public.subscriptions;
  v_months integer;
  v_amount bigint;
  v_paid_through timestamptz;
  v_kept jsonb;
  v_end timestamptz;
  v_refunded bigint;
  v_spare public.payments;
begin
  if p_kind not in ('refund', 'chargeback') then raise exception 'bad_kind' using errcode = '22023'; end if;
  select * into p from public.payments where reference = p_reference for update;
  if p.id is null then return 'unknown'; end if;
  if p.status = 'reversed' then return 'already'; end if;
  if p.status <> 'success' then return 'not_paid'; end if;
  -- F18-08: the same processed refund delivered again is already counted (a pending admin request
  -- with this id is completed below, as before); and a refund is measured against
  -- what is left of the payment, so parts that add up to the whole reverse it.
  if p_refund_id is not null and exists (select 1 from public.refunds where paystack_refund_id = p_refund_id and status = 'processed') then
    return 'already';
  end if;
  select coalesce(sum(amount_kobo), 0) into v_refunded from public.refunds where payment_id = p.id and status = 'processed';
  if v_refunded >= p.amount_kobo then return 'already'; end if;
  v_amount := least(coalesce(nullif(p_amount_kobo, 0), p.amount_kobo), p.amount_kobo - v_refunded);

  insert into public.refunds (space_id, payment_id, amount_kobo, status, reason, paystack_refund_id, processed_at)
  values (p.space_id, p.id, v_amount, 'processed', p_kind, p_refund_id, private.rules_now());

  if v_refunded + v_amount >= p.amount_kobo then
    update public.payments set status = 'reversed', gateway_response = left(p_kind || ': reversed', 200) where id = p.id;
    -- F18-12: the payment refunded is the one that gave the month, and the flagged second one still
    -- stands. She has paid once, so the month stays and the second payment is what paid for it.
    if p.kind = 'membership' and not private.gave_no_month(p.id) then
      select q.* into v_spare from public.payments q
       where q.space_id = p.space_id and q.user_id = p.user_id and q.kind = 'membership' and q.status = 'success'
         and private.gave_no_month(q.id)
         and exists (select 1 from public.audit_log a where a.target_id = q.id and a.action = 'payment.duplicate'
                        and a.details ->> 'other_reference' = p.reference)
       order by q.created_at limit 1 for update;
      if v_spare.id is not null then
        update public.invoices d set subscription_id = i.subscription_id, period_start = i.period_start, period_end = i.period_end
          from public.invoices i where d.id = v_spare.invoice_id and i.id = p.invoice_id;
        insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
        values (p.space_id, null, 'payment.duplicate_kept', 'payments', v_spare.id,
                jsonb_build_object('reference', v_spare.reference, 'other_reference', p.reference));
      end if;
    end if;
    -- The month it paid for is taken back (memberships only; never before now), if it gave one.
    if p.kind = 'membership' and v_spare.id is null and not private.gave_no_month(p.id) then
      select * into v_sub from public.subscriptions
       where space_id = p.space_id and user_id = p.user_id and status not in ('cancelled', 'ended')
       order by created_at desc limit 1 for update;
      if v_sub.id is not null and v_sub.current_period_end is not null then
        -- PLANS-01: the months this payment bought (12 for a 12-month plan), never the plan she is on now. A payment
        -- with no plan (none since this migration) counts as one month.
        v_months := coalesce((select interval_months from public.member_plans where id = p.plan_id), 1);
        -- REFUND-DAYS: what she keeps comes from her retained paid invoices, not from calendar months taken off the end.
        v_kept := private.period_without(v_sub.id, p.id, v_months);
        -- 'untouched': the payment refunded isn't part of the period she is paid to now (see above). The period stands.
        if v_kept ->> 'basis' <> 'untouched' then
          v_end := (v_kept ->> 'end')::timestamptz;
          v_paid_through := greatest(private.rules_now(), v_end);
          update public.subscriptions
             set current_period_start = case
                   when (v_kept ->> 'start')::timestamptz < v_paid_through then (v_kept ->> 'start')::timestamptz
                   when current_period_start < v_paid_through then current_period_start
                   else v_paid_through - make_interval(months => v_months) end,
                 current_period_end = v_paid_through,
                 next_charge_at = v_paid_through
           where id = v_sub.id;
          -- Nothing left paid: past due with the usual grace, so they can pay again.
          if v_end <= private.rules_now() then
            update public.subscriptions
               set status = 'past_due', grace_ends_at = private.rules_now() + interval '5 days', failed_attempts = 0
             where id = v_sub.id and status in ('active', 'past_due');
          end if;
        end if;
        insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
        values (p.space_id, null, 'subscription.period_taken_back', 'subscriptions', v_sub.id,
                jsonb_build_object('reference', p.reference, 'months', v_months, 'kind', p_kind, 'basis', v_kept ->> 'basis',
                                   'from', v_sub.current_period_end, 'to', coalesce(v_paid_through, v_sub.current_period_end)));
        -- PLANS-01 (Reviewer, 18 Dec): a 3, 6 or 12-month payment fully refunded or charged back puts her back on the
        -- Space's monthly plan, and her card is never charged again by itself: if she comes back she pays N5,000
        -- through the renew link, never another N50,000 taken automatically.
        if v_months > 1 then
          update public.subscriptions
             set plan_id = coalesce((select m.id from public.member_plans m where m.space_id = p.space_id and m.active
                                      order by m.created_at limit 1), plan_id),
                 next_plan_id = null, payment_method_id = null
           where id = v_sub.id;
          insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
          values (p.space_id, null, 'subscription.back_to_monthly', 'subscriptions', v_sub.id,
                  jsonb_build_object('reference', p.reference, 'months', v_months, 'kind', p_kind));
        end if;
        -- PAY-BETA-1 (Reviewer, 19 Dec): any plan length. A payment refunded or charged back in full takes her card off
        -- renewals, so nothing is taken again by itself: before this a monthly one went past due with next_charge_at
        -- now, and claim_renewals charged the same card N5,000 again within a minute. The card itself is kept; she
        -- pays again herself from Membership if she wants to.
        update public.subscriptions set payment_method_id = null
         where id = v_sub.id and payment_method_id is not null;
        if found then
          insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
          values (p.space_id, null, 'subscription.card_removed', 'subscriptions', v_sub.id,
                  jsonb_build_object('reference', p.reference, 'months', v_months, 'kind', p_kind));
        end if;
      end if;
    end if;
  end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p.space_id, null, 'payment.' || p_kind, 'payments', p.id,
          jsonb_build_object('reference', p_reference, 'amount_kobo', v_amount, 'full', v_refunded + v_amount >= p.amount_kobo,
                             'refunded_before_kobo', v_refunded));
  return 'applied';
end;
$function$;
revoke all on function public.apply_payment_reversal(text,text,bigint,bigint) from public, anon, authenticated, service_role;
grant execute on function public.apply_payment_reversal(text,text,bigint,bigint) to service_role
;

-- public.apply_payment_success(text,jsonb): main's body and grants.
CREATE OR REPLACE FUNCTION public.apply_payment_success(p_reference text, p_verified jsonb)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  p public.payments;
  v_plan public.member_plans;
  v_sub public.subscriptions;
  v_customer uuid;
  v_method uuid;
  v_paid_at timestamptz := coalesce(nullif(p_verified ->> 'paid_at', '')::timestamptz, now());
  v_auth jsonb := p_verified -> 'authorization';
  v_start timestamptz;
  v_channel public.payment_channel;
  v_cancelled public.subscriptions;
  v_first public.payments;
  v_months integer;
begin
  -- MONEY-AFTER-STOPPING: the same turn as request_account_deletion, taken before the payment's own row.
  perform private.leaving_for_good((select user_id from public.payments where reference = p_reference));
  select * into p from public.payments where reference = p_reference for update;
  if p.id is null then return 'unknown'; end if;
  if p.status = 'success' then return 'already'; end if;
  -- F-17: a chargeback or a full refund reversed it. A success that still arrives (a late webhook,
  -- a retry, the pending sweep) never reopens it or adds a period; one audit row says it came.
  if p.status = 'reversed' then
    if not exists (select 1 from public.audit_log a where a.target_id = p.id and a.action = 'payment.success_after_reversal') then
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (p.space_id, null, 'payment.success_after_reversal', 'payments', p.id,
              jsonb_build_object('reference', p.reference, 'amount_kobo', p.amount_kobo));
    end if;
    return 'already';
  end if;
  if coalesce(p_verified ->> 'status', '') <> 'success'
     or (p_verified ->> 'amount')::bigint is distinct from p.amount_kobo
     or upper(coalesce(p_verified ->> 'currency', '')) <> p.currency then
    update public.payments set gateway_response = left('mismatch: ' || coalesce(p_verified ->> 'status', '?') || ' '
           || coalesce(p_verified ->> 'amount', '?') || ' ' || coalesce(p_verified ->> 'currency', '?'), 200)
     where id = p.id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p.space_id, null, 'payment.mismatch', 'payments', p.id, jsonb_build_object('reference', p_reference));
    return 'mismatch';
  end if;

  v_channel := case p_verified ->> 'channel'
    when 'card' then 'card' when 'bank_transfer' then 'bank_transfer' when 'ussd' then 'ussd' when 'bank' then 'bank'
    when 'mobile_money' then 'mobile_money' when 'qr' then 'qr' else 'other' end;

  -- The member's Paystack customer.
  if p.user_id is not null then
    insert into public.billing_customers as c (space_id, user_id, paystack_customer_code, email)
    values (p.space_id, p.user_id, p_verified #>> '{customer,customer_code}', coalesce(p_verified #>> '{customer,email}', ''))
    on conflict (space_id, user_id) do update
      set paystack_customer_code = coalesce(excluded.paystack_customer_code, c.paystack_customer_code),
          email = case when excluded.email <> '' then excluded.email else c.email end
    returning c.id into v_customer;
  end if;

  -- A reusable card authorization, for renewals (PAY-04). Never the card number.
  if v_customer is not null and coalesce((v_auth ->> 'reusable')::boolean, false) and v_auth ->> 'authorization_code' is not null then
    update public.payment_methods set is_default = false where customer_id = v_customer and is_default;
    insert into public.payment_methods as m (space_id, customer_id, authorization_code, signature, channel, card_brand, last4,
                                             exp_month, exp_year, bank, reusable, is_default)
    values (p.space_id, v_customer, v_auth ->> 'authorization_code', v_auth ->> 'signature', v_channel, v_auth ->> 'brand',
            v_auth ->> 'last4', nullif(v_auth ->> 'exp_month', '')::smallint, nullif(v_auth ->> 'exp_year', '')::smallint,
            v_auth ->> 'bank', true, true)
    on conflict (customer_id, authorization_code) do update set is_default = true, disabled_at = null
    returning m.id into v_method;
  end if;

  update public.payments
     set status = 'success', paystack_id = nullif(p_verified ->> 'id', '')::bigint, channel = v_channel,
         fees_kobo = nullif(p_verified ->> 'fees', '')::bigint, paid_at = v_paid_at, verified_at = now(),
         gateway_response = left(p_verified ->> 'gateway_response', 200), payment_method_id = coalesce(v_method, payment_method_id)
   where id = p.id;
  if p.invoice_id is not null then
    update public.invoices set status = 'paid', paid_at = v_paid_at where id = p.invoice_id;
  end if;

  -- Membership: one more period, from the later of now-paid and the current period's end.
  if p.kind = 'membership' and p.user_id is not null then
    select * into v_sub from public.subscriptions
     where space_id = p.space_id and user_id = p.user_id and status not in ('cancelled', 'ended')
     order by created_at desc limit 1 for update;
    if v_sub.id is null then
      -- F18-11: a payment begun before she cancelled that arrives after it never restarts the
      -- membership. It stays paid, and admins see it flagged for a refund by hand.
      select s.* into v_cancelled from public.subscriptions s
       where s.space_id = p.space_id and s.user_id = p.user_id and s.status in ('cancelled', 'ended')
         and s.cancelled_at is not null and s.cancelled_at >= p.created_at
       order by s.cancelled_at desc limit 1;
    end if;
    if v_sub.id is null and (v_cancelled.id is not null or private.leaving_for_good(p.user_id)
         -- They've left the group since they started paying.
         or not exists (select 1 from public.memberships where space_id = p.space_id and user_id = p.user_id and status in ('active', 'deactivated'))) then
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (p.space_id, null, 'payment.after_cancel', 'payments', p.id,
              jsonb_build_object('reference', p_reference, 'amount_kobo', p.amount_kobo, 'cancelled_at', v_cancelled.cancelled_at));
    elsif v_sub.id is null then
      -- PLANS-01: the plan this payment was for, or (older payments) the Space's monthly plan.
      select * into v_plan from public.member_plans where id = p.plan_id;
      if v_plan.id is null then
        select * into v_plan from public.member_plans where space_id = p.space_id and active order by created_at limit 1;
      end if;
      if v_plan.id is not null then
        insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at, free_waits)
        select p.space_id, p.user_id, v_plan.id, 'active', f, f is not null from private.newcomer_free_until(p.space_id, p.user_id) f
        returning * into v_sub;
      end if;
    else
      -- PLANS-01: the plan this payment was for (a first payment's choice, or the next plan); else hers.
      select * into v_plan from public.member_plans where id = coalesce(p.plan_id, v_sub.plan_id);
    end if;
    -- F18-12: she had two checkouts open at once and both were paid. The other one already gave her the
    -- month she is in, so this one is kept as paid, gives no second month, and is flagged for a refund
    -- by hand. A checkout opened after the other was paid is a month bought on purpose: it still counts.
    -- Two that land together wait for each other on the subscription row above.
    if v_sub.id is not null and v_sub.current_period_end > v_paid_at then
      select q.* into v_first from public.payments q
       where q.space_id = p.space_id and q.user_id = p.user_id and q.id <> p.id
         and q.kind = 'membership' and q.status = 'success'
         and coalesce(q.verified_at, q.paid_at, q.created_at) > p.created_at
         and not private.gave_no_month(q.id)
       order by coalesce(q.verified_at, q.paid_at, q.created_at) desc limit 1;
    end if;
    if v_first.id is not null then
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (p.space_id, null, 'payment.duplicate', 'payments', p.id,
              jsonb_build_object('reference', p_reference, 'amount_kobo', p.amount_kobo, 'other_reference', v_first.reference));
    elsif v_sub.id is not null then
      -- PLANS-01: the months the payment's own plan gives. A payment with no plan (none since this migration) buys one.
      v_months := case when p.plan_id is not null then coalesce(v_plan.interval_months, 1) else 1 end;
      v_start := greatest(v_paid_at, v_sub.current_period_end, private.trial_end(v_sub));   -- FREE-DAYS
      update public.subscriptions
         set status = 'active', current_period_start = v_start,
             current_period_end = v_start + make_interval(months => v_months),
             next_charge_at = v_start + make_interval(months => v_months),
             failed_attempts = 0, grace_ends_at = null, trial_ends_at = null, free_until = case when private.trial_end(v_sub) > v_paid_at then v_start else free_until end,
             payment_method_id = coalesce(v_method, payment_method_id),
             -- PLANS-01: from this payment she is on the plan it paid for; a move it carried out is done.
             plan_id = case when p.plan_id is not null then v_plan.id else plan_id end,
             next_plan_id = case when p.plan_id is not null and next_plan_id = p.plan_id then null else next_plan_id end
       where id = v_sub.id;
      -- PAY-LATE: it took long enough that they've left the page.
      perform private.say_late_payment(p, v_start + make_interval(months => v_months));
      if p.invoice_id is not null then
        -- F18-09: record the period this payment bought on its invoice, whether or not the invoice
        -- already named the subscription (checkout during a trial, card renewals).
        update public.invoices set subscription_id = v_sub.id, period_start = v_start,
               period_end = v_start + make_interval(months => v_months)
         where id = p.invoice_id and period_start is null;
      end if;
    end if;
  end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p.space_id, null, 'payment.succeeded', 'payments', p.id,
          jsonb_build_object('reference', p_reference, 'amount_kobo', p.amount_kobo, 'channel', v_channel, 'plan_id', p.plan_id));
  return 'applied';
end;
$function$;
revoke all on function public.apply_payment_success(text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.apply_payment_success(text,jsonb) to service_role
;

-- public.decide_extension(uuid,boolean,date,text): main's body and grants.
CREATE OR REPLACE FUNCTION public.decide_extension(p_request uuid, p_approve boolean, p_new_date date DEFAULT NULL::date, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_tz text;
  v_new timestamptz;
  r public.extension_requests;
  sub public.subscriptions;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  -- What it's about first, then the request: the order the member's own steps take them in, so an answer and a
  -- payment at the same moment wait for each other instead of one failing.
  select * into r from public.extension_requests where id = p_request;
  perform 1 from public.miss_items where id = r.miss_item_id for update;
  perform 1 from public.subscriptions where id = r.subscription_id for update;
  select * into r from public.extension_requests where id = p_request for update;
  if r.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not private.has_role(r.space_id, '{owner}') then raise exception 'owner_only' using errcode = '42501'; end if;
  if r.status <> 'pending' then raise exception 'already_decided' using errcode = '22023'; end if;
  if r.deadline <= v_now then raise exception 'too_late' using errcode = '22023'; end if;
  if char_length(v_note) > 500 then raise exception 'note_too_long' using errcode = '22023'; end if;

  if p_approve then
    if p_new_date is null then raise exception 'date_required' using errcode = '22023'; end if;
    v_tz := coalesce((select time_zone from public.profiles where id = r.user_id), 'Africa/Lagos');
    -- The new date at the same time of day as the old deadline, in the member's own zone.
    v_new := (p_new_date + (r.deadline at time zone v_tz)::time) at time zone v_tz;
    if v_new <= r.deadline then raise exception 'date_too_early' using errcode = '22023'; end if;

    -- Before the deadline moves, so this request is answered and not closed by the triggers below.
    update public.extension_requests set status = 'approved', new_due_at = v_new, note = v_note,
           decided_by = v_user, decided_at = v_now
     where id = r.id;

    if r.kind = 'donation' then
      update public.miss_items set due_at = v_new
       where id = r.miss_item_id and status = 'open' and submitted_at is null and bailed_at is null;
      if not found then raise exception 'not_open' using errcode = '22023'; end if;
      -- The 6-hour reminder goes out once for each item. If it already has, set it aside, so the new deadline gets its own.
      update public.notifications set dedupe_key = dedupe_key || ':before:' || r.id
       where space_id = r.space_id and user_id = r.user_id and dedupe_key = 'item:' || r.miss_item_id || ':6h';
    else
      select * into sub from public.subscriptions where id = r.subscription_id for update;
      if sub.status = 'past_due' then
        -- Back to a renewal due on the new date: no grace running, the retry count starts again.
        update public.subscriptions set status = 'active', failed_attempts = 0, grace_ends_at = null,
               next_charge_at = v_new, updated_at = now()
         where id = sub.id;
      elsif sub.status = 'active' and not sub.cancel_at_period_end then
        update public.subscriptions set next_charge_at = v_new, updated_at = now() where id = sub.id;
      else
        raise exception 'not_open' using errcode = '22023';
      end if;
    end if;

    perform private.queue_notification(r.space_id, r.user_id, 'system', 'You have more time',
      left('Your ' || private.extension_label(r.kind) || ' is now due ' || private.extension_day(v_new, r.user_id) || '.'
           || coalesce(' ' || v_note, ''), 200),
      case r.kind when 'donation' then '/today/item/' || r.miss_item_id else '/you/membership' end, 'extension-decided:' || r.id, true);
  else
    update public.extension_requests set status = 'declined', note = v_note, decided_by = v_user, decided_at = v_now
     where id = r.id;
    perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your request for more time was declined',
      left('Your ' || private.extension_label(r.kind) || ' is still due ' || private.extension_day(r.deadline, r.user_id) || '.'
           || coalesce(' ' || v_note, ''), 200),
      case r.kind when 'donation' then '/today/item/' || r.miss_item_id else '/you/membership' end, 'extension-decided:' || r.id, true);
  end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_user, case when p_approve then 'extension.approved' else 'extension.declined' end,
          'extension_requests', r.id,
          jsonb_build_object('kind', r.kind, 'deadline', r.deadline, 'new_due_at', v_new, 'note', v_note));
  return jsonb_build_object('status', case when p_approve then 'approved' else 'declined' end, 'new_due_at', v_new);
end;
$function$;
revoke all on function public.decide_extension(uuid,boolean,date,text) from public, anon, authenticated, service_role;
grant execute on function public.decide_extension(uuid,boolean,date,text) to authenticated, service_role
;

-- private.block_lapsed_memberships(): main's body and grants.
CREATE OR REPLACE FUNCTION private.block_lapsed_memberships()
 RETURNS integer
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with b as (
    update public.subscriptions set status = 'blocked'
     where status = 'past_due' and grace_ends_at is not null and grace_ends_at <= private.rules_now()
    returning id, space_id
  )
  select count(*)::integer from b
$function$;
revoke all on function private.block_lapsed_memberships() from public, anon, authenticated, service_role;

-- private.park_space(uuid): main's body and grants.
CREATE OR REPLACE FUNCTION private.park_space(p_space uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c_park constant interval := interval '876000 hours';
  v_report jsonb;
begin
  -- Days that are already over are closed first, as they would have been a minute later.
  for i in 1 .. 100 loop
    perform private.enqueue_day_closes(private.rules_now(), 60, 500, p_space);
    v_report := private.process_day_close_batch(private.rules_now(), 500, p_space);
    exit when (v_report ->> 'closed')::int + (v_report ->> 'failed')::int + (v_report ->> 'skipped')::int = 0;
  end loop;
  update public.subscriptions set trial_ends_at = trial_ends_at + c_park, next_charge_at = next_charge_at + c_park, grace_ends_at = grace_ends_at + c_park
   where space_id = p_space and status not in ('ended', 'blocked');
  update public.membership_exits set access_until = access_until + c_park where space_id = p_space and ended_at is null;
  update public.extension_requests set deadline = deadline + c_park where space_id = p_space and status = 'pending';
  update public.pardon_requests set created_at = created_at + c_park where space_id = p_space and status = 'open';
  -- Any that couldn't be closed are found again when it opens.
  delete from private.day_close_queue where space_id = p_space and status in ('pending', 'retry');
  update public.spaces set status = 'suspended', paused_at = private.rules_now() where id = p_space;
end;
$function$;
revoke all on function private.park_space(uuid) from public, anon, authenticated, service_role;

-- private.queue_due_notifications(): main's body and grants.
CREATE OR REPLACE FUNCTION private.queue_due_notifications()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now timestamptz := private.rules_now();
  m record;
  v_tz text;
  v_local timestamp;
  v_day date;
  v_lock timestamptz;
  v_total integer;
  v_done integer;
  v_standard integer;
  v_item record;
  v_before integer;
  v_queued integer := 0;
  v_first text;
  v_need integer;
  v_paused text;
  v_paused_url text;
  v_started timestamptz := clock_timestamp();
  v_turn integer;
  v_failed integer := 0;
begin
  for m in
    select ms.space_id, ms.user_id from public.memberships ms join private.producer_page('recurring') page on page.source_id = ms.id
      join public.spaces sp on sp.id = ms.space_id and sp.status = 'active'
     where ms.status = 'active'
  loop
    v_turn := v_queued;
    begin                                                    -- ONE-TURN-EACH
    v_tz := private.member_time_zone(m.space_id, m.user_id);
    v_local := v_now at time zone v_tz;
    v_day := v_local::date;
    if v_now < private.lock_at(m.space_id, m.user_id, v_day - 1) then v_day := v_day - 1; end if;
    v_lock := private.lock_at(m.space_id, m.user_id, v_day);
    v_standard := coalesce((select daily_standard_pct from public.space_settings where space_id = m.space_id), 80);
    select count(*), count(*) filter (where d.done) into v_total, v_done
      from private.tasks_on(m.space_id, m.user_id, v_day) t
      left join public.task_days d on d.task_id = t.id and d.day = v_day;
    v_need := greatest(1, ceil(v_standard * v_total / 100.0)::int - v_done);

    select p.line, p.url into v_paused, v_paused_url from private.paused_line(m.space_id, m.user_id, v_now) p;   -- TRUE-REMINDERS
    if v_total > 0 and v_now < v_lock and not exists (select 1 from public.free_days where space_id = m.space_id and day = v_day)
       and not exists (select 1 from public.leave_days where space_id = m.space_id and user_id = m.user_id and day = v_day and status = 'booked')
       -- D-14 (reviewer, #27): a paused day (D-06) gets no reminders either.
       and not exists (select 1 from public.pauses where space_id = m.space_id and user_id = m.user_id and cancelled_at is null
                        and v_day between start_day and end_day) then
      -- Morning plan: 5:30 to 9am. Wording from the 03 Copy Deck (Notifications).
      if v_paused is not null then
        if v_local::time >= time '05:30' and v_local::time < time '09:00' then
          perform private.queue_notification(m.space_id, m.user_id, 'morning', 'Ticking is paused', left(v_paused, 200),
            v_paused_url, 'morning:' || v_day);
          v_queued := v_queued + 1;
        elsif v_local::time >= time '20:00' and v_local::time < time '21:00' then
          perform private.queue_notification(m.space_id, m.user_id, 'nudge', 'Ticking is still paused', left(v_paused, 200),
            v_paused_url, 'nudge:' || v_day);
          v_queued := v_queued + 1;
        end if;
      elsif v_local::time >= time '05:30' and v_local::time < time '09:00' then
        select t.title into v_first from private.tasks_on(m.space_id, m.user_id, v_day) t
         order by coalesce(t.at_time, case t.anchor when 'after_fajr' then time '05:40' when 'morning' then time '07:00'
                                         when 'after_zuhr' then time '13:15' when 'after_asr' then time '16:30'
                                         when 'after_maghrib' then time '18:45' when 'after_isha' then time '20:15'
                                         when 'evening' then time '21:00' else time '14:00' end), t.title
         limit 1;
        perform private.queue_notification(m.space_id, m.user_id, 'morning', 'Your day is ready',
          left(format('%s action%s today. First up: %s.', v_total, case when v_total = 1 then '' else 's' end, v_first), 200),
          '/today', 'morning:' || v_day);
        v_queued := v_queued + 1;
      end if;
      -- FIRST-PRAYERS: the morning the five prayers first count.
      if v_local::time >= time '05:30' and v_local::time < time '09:00'
         and private.is_first_prayer_day(m.space_id, m.user_id, v_day) then
        perform private.queue_notification(m.space_id, m.user_id, 'system', 'Your five daily prayers count from today',
          'Tick each one after you pray it.', '/today', 'prayers-first:' || v_day);
        v_queued := v_queued + 1;
      end if;
      -- FIRST-PRAYERS (Reviewer, c602): on the prayers' first day the evening notices count only their own actions,
      -- so neither is sent once those are enough, and "You need 4 more" never counts a prayer.
      if v_local::time >= time '20:00' and private.is_first_prayer_day(m.space_id, m.user_id, v_day) then
        select count(*) filter (where t.builtin is null), count(*) filter (where t.builtin is null and d.done) into v_total, v_done
          from private.tasks_on(m.space_id, m.user_id, v_day) t
          left join public.task_days d on d.task_id = t.id and d.day = v_day;
        v_need := greatest(1, ceil(v_standard * v_total / 100.0)::int - v_done);
      end if;
      -- 8pm nudge if under 50%: 8pm to 9pm.
      if v_paused is null and v_local::time >= time '20:00' and v_local::time < time '21:00' and v_done * 100 < 50 * v_total
         and private.counts_on(m.space_id, m.user_id, v_day) then   -- NEWCOMERS
        perform private.queue_notification(m.space_id, m.user_id, 'nudge', 'Still time today',
          format('%s action%s left. You need %s more for %s%%.', v_total - v_done, case when v_total - v_done = 1 then '' else 's' end,
                 v_need, v_standard), '/today', 'nudge:' || v_day);
        v_queued := v_queued + 1;
      end if;
      -- The lock warning: in the last hour, if under the standard. Urgent.
      if v_paused is null and v_now >= v_lock - interval '1 hour' and v_done * 100 < v_standard * v_total
         and private.counts_on(m.space_id, m.user_id, v_day) then   -- NEWCOMERS
        perform private.queue_notification(m.space_id, m.user_id, 'last_call', 'One hour to the lock',
          format('%s more and today counts.', v_need), '/today', 'lastcall:' || v_day, true);
        v_queued := v_queued + 1;
      end if;
    end if;

    -- NEWCOMERS: "Save and finish later" and never back.
    if v_local::time >= time '10:00' and v_local::time < time '11:00' then
      perform private.queue_notification(m.space_id, m.user_id, 'system', 'Finish setting up',
        'Your first day can''t start until you choose your goals and accept the rules.',
        '/welcome/' || coalesce((select o.step from public.onboarding o where o.space_id = m.space_id and o.user_id = m.user_id), 1),
        'setup:' || v_local::date)
        from private.rules_first r
       where r.space_id = m.space_id and r.user_id = m.user_id and r.first_day is null
         and v_local::date - r.since in (1, 4)
         and not exists (select 1 from public.onboarding o where o.space_id = m.space_id and o.user_id = m.user_id and o.from_old_app);
    end if;

    -- NEWCOMERS: the evening before the season's first day, once: their practice ends.
    if v_local::time >= time '19:00' and v_local::time < time '21:00' then
      perform private.queue_notification(m.space_id, m.user_id, 'system', 'Tomorrow counts',
        'Your first day is tomorrow, ' || to_char(v_local::date + 1, 'FMDay FMDD FMMonth') || '. It counts from Fajr.',
        '/today', 'firstday:' || (v_local::date + 1))
        from private.rules_first r
       where r.space_id = m.space_id and r.user_id = m.user_id and r.first_day is not null
         and r.counts_from = v_local::date + 1 and r.first_day <= r.counts_from
         and not exists (select 1 from public.onboarding o where o.space_id = m.space_id and o.user_id = m.user_id and o.from_old_app);
    end if;

    -- Missed-day deadlines (C5): urgent.
    if to_regclass('public.miss_items') is not null then
      for v_item in
        execute 'select i.id, i.kind::text as kind, i.due_at, p.first_name as member_name from public.miss_items i
                  join public.profiles p on p.id = i.member_id
                  where i.space_id = $1 and i.owner_id = $2 and i.status = ''open'' and i.due_at > $3' using m.space_id, m.user_id, v_now
      loop
        v_before := case when v_item.kind = 'donation' then 6 when v_item.due_at - v_now <= interval '1 hour' then 1 else 2 end;
        if v_item.due_at - v_now <= make_interval(hours => v_before) then
          perform private.queue_notification(m.space_id, m.user_id, 'deadline',
            left(case v_item.kind when 'donation' then 'Donation proof due soon'
                                  when 'buddy_note' then coalesce(v_item.member_name, 'Your buddy') || ' needs you'
                                  else 'Your reflection is due' end, 80),
            case v_item.kind
              when 'donation' then 'Upload the proof by ' || to_char(v_item.due_at at time zone v_tz, 'FMHH12am Dy') || case when v_paused is null then ', or ticking pauses.' else '.' end
              when 'buddy_note' then 'Send them a 2-minute voice note by ' || to_char(v_item.due_at at time zone v_tz, 'FMHH12am') || '.'
              else '5 minutes on yesterday. Due ' || to_char(v_item.due_at at time zone v_tz, 'FMHH12am') || '.' end,
            '/today/item/' || v_item.id, 'item:' || v_item.id || ':' || v_before || 'h', true);
          v_queued := v_queued + 1;
        end if;
      end loop;
    end if;
    -- G-WR: the weekly review reminder, Sunday at 8pm.
    v_queued := v_queued + private.queue_weekly_review_reminder(m.space_id, m.user_id, v_now);
    -- NOTIF-1 and NOTIF-3.
    v_queued := v_queued + private.queue_whatsapp_waiting(m.space_id, m.user_id, v_now) + private.queue_missed_morning(m.space_id, m.user_id, v_now);
    exception when others then
      v_queued := v_turn;
      v_failed := v_failed + 1;
      raise warning 'reminders_failed %', sqlstate;          -- no name or id: others read the logs
    end;
    -- GOALS-CARRY: from noon on a month's last day, or later for someone missed then.
    begin
      v_queued := v_queued + private.carry_month(m.space_id, m.user_id, v_now);
    exception when others then
      v_failed := v_failed + 1;
      raise warning 'goals_carry_failed %', sqlstate;
    end;
  end loop;
  perform public.record_job_run('wmt-queue-notifications', v_started, v_failed = 0, case when v_failed > 0 then 'BATCH_FAILED' end);
  return v_queued;
end;
$function$;
revoke all on function private.queue_due_notifications() from public, anon, authenticated, service_role;

-- private.unpark_space(uuid): main's body and grants.
CREATE OR REPLACE FUNCTION private.unpark_space(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.spaces;
  v_now timestamptz := private.rules_now();
  v_closed interval;
  v_requests uuid[];
  v_from date;
  v_to date;
begin
  select * into s from public.spaces where id = p_space;
  -- In hours, for the same reason as the parking.
  v_closed := make_interval(secs => extract(epoch from v_now - coalesce(s.paused_at, v_now)));
  update public.spaces set status = 'active', paused_at = null, closed_by_owner = false where id = p_space;

  -- Every day that was still open when it closed, up to today, wherever each member is: free, like Eid.
  select min(case when private.lock_at(p_space, m.user_id, d.day - 1) > s.paused_at then d.day - 1 else d.day end), max((v_now at time zone d.tz)::date) into v_from, v_to
    from public.memberships m
    cross join lateral (select z.tz, (coalesce(s.paused_at, v_now) at time zone z.tz)::date as day from (select private.member_time_zone(p_space, m.user_id) as tz) z) d
   where m.space_id = p_space and m.status = 'active';
  insert into public.free_days (space_id, day, reason, created_by)
  select p_space, x::date, 'Group paused', private.current_user_id() from generate_series(v_from, v_to, interval '1 day') x
  on conflict do nothing;

  select coalesce(array_agg(id), '{}') into v_requests from public.extension_requests where space_id = p_space and status = 'pending';
  update public.subscriptions
     set trial_ends_at = private.unpark(trial_ends_at, v_closed), next_charge_at = private.unpark(next_charge_at, v_closed), grace_ends_at = private.unpark(grace_ends_at, v_closed),
         current_period_end = current_period_end + v_closed, free_until = free_until + v_closed
   where space_id = p_space and status not in ('ended', 'blocked');
  update public.membership_exits set access_until = private.unpark(access_until, v_closed) where space_id = p_space and ended_at is null;
  update public.miss_items set due_at = due_at + v_closed where space_id = p_space and status = 'open';
  -- A longer paid period normally means the fee was paid, which closes a request for more time (D-20). Not here.
  update public.extension_requests set status = 'pending', decided_at = null, deadline = private.unpark(deadline, v_closed) where id = any (v_requests);
  update public.pardon_requests set created_at = private.unpark(created_at, v_closed) where space_id = p_space and status = 'open';

  return jsonb_build_object('paused_at', s.paused_at, 'free_from', v_from, 'free_to', v_to);
end;
$function$;
revoke all on function private.unpark_space(uuid) from public, anon, authenticated, service_role;

-- public.reactivate_member(uuid,uuid,uuid): main's body and grants.
CREATE OR REPLACE FUNCTION public.reactivate_member(p_space uuid, p_user uuid, p_family uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_admin uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_role public.space_role;
  x public.member_deactivations;
  v_until date;
  v_days integer;
  v_shift interval;
begin
  perform private.require_owner(p_space); /* OWNER-ONLY */
  select role into v_role from public.memberships where space_id = p_space and user_id = p_user and status = 'deactivated' for update;
  if not found then raise exception 'not_deactivated' using errcode = 'P0001'; end if;
  perform private.may_deactivate(p_space, p_user, v_role);
  select * into x from public.member_deactivations where space_id = p_space and user_id = p_user and reactivated_at is null for update;
  if x.id is null then raise exception 'not_deactivated' using errcode = 'P0001'; end if;
  if p_family is not null then
    if not exists (select 1 from public.buddy_families where id = p_family and space_id = p_space and archived_at is null) then
      raise exception 'family_not_found' using errcode = 'P0001';
    end if;
    perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_family, 0));
    if (select count(*) from public.buddy_family_members where family_id = p_family and left_on is null) >= 10 then
      raise exception 'family_full' using errcode = 'P0001';
    end if;
  end if;

  -- Today is still neutral; their days count from tomorrow.
  v_until := private.member_date(p_space, p_user);
  v_days := greatest(0, v_until - x.from_day + 1);
  v_shift := make_interval(days => v_days);

  -- The subscription thaws first, so that the pauses below move an active or trial one on by the days away.
  update public.subscriptions
     set status = case when status = 'paused' then x.subscription_status
                       when status = 'blocked' and x.subscription_status <> 'blocked' then 'past_due'
                       else status end
   where id = x.subscription_id and status in ('paused', 'blocked');
  update public.subscriptions
     set grace_ends_at = grace_ends_at + v_shift, next_charge_at = next_charge_at + v_shift
   where id = x.subscription_id and status = 'past_due';

  update public.memberships set status = 'active' where space_id = p_space and user_id = p_user;

  -- Leave they had booked in those days is given back; a pause they already had keeps its own days (and its fee).
  update public.leave_days set status = 'cancelled', cancelled_at = v_now
   where space_id = p_space and user_id = p_user and status = 'booked' and day between x.from_day and v_until;
  insert into public.pauses (space_id, user_id, start_day, end_day)
  select p_space, p_user, min(day), max(day)
    from (select day, run, (row_number() over (partition by run order by day) - 1) / 30 as part    -- 30 days a pause at most
            from (select d::date as day, d::date - (row_number() over (order by d))::int as run
                    from generate_series(x.from_day, v_until, interval '1 day') d
                   where not exists (select 1 from public.pauses p where p.space_id = p_space and p.user_id = p_user
                                       and p.cancelled_at is null and d::date between p.start_day and p.end_day)) g) h
   group by run, part;
  insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
  select p_space, p_user, d::date,
         case when exists (select 1 from public.free_days f where f.space_id = p_space and f.day = d::date) then 'free' else 'paused' end::public.day_status,
         0, 0, 0, false, false
    from generate_series(x.from_day, v_until - 1, interval '1 day') d
  on conflict (space_id, user_id, day) do nothing;
  perform private.refresh_streak(p_space, p_user);

  -- What they owed stays; a deadline that hadn't passed keeps the time it had left.
  update public.miss_items set due_at = due_at + v_shift
   where space_id = p_space and owner_id = p_user and status in ('open', 'submitted') and due_at > x.deactivated_at;

  if p_family is not null then
    insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values (p_space, p_family, p_user, v_until + 1);
    perform private.family_audit(p_space, 'family.add_member', p_family, jsonb_build_object('user_id', p_user, 'reactivated', true));
  end if;

  perform private.goals_come_back(p_space, p_user, v_until + 1);   -- GOALS-CARRY
  update public.member_deactivations set reactivated_by = v_admin, reactivated_at = v_now, until_day = v_until where id = x.id;
  perform private.queue_notification(p_space, p_user, 'system', 'Welcome back',
    'Your membership is active again. Your days count from tomorrow.', '/today', 'reactivated:' || x.id);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_admin, 'membership.reactivated', 'memberships', p_user,
          jsonb_build_object('from_day', x.from_day, 'until_day', v_until, 'days', v_days, 'family', p_family));
end;
$function$;
revoke all on function public.reactivate_member(uuid,uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.reactivate_member(uuid,uuid,uuid) to authenticated, service_role
;
drop function if exists private.paused_started_before_today(uuid,uuid,date);

-- ===== 20270222930000_no_fee =====
drop trigger if exists memberships_no_fee_leaving on public.memberships;
drop trigger if exists subscriptions_no_fee on public.subscriptions;

-- public.admin_members(uuid,boolean): main's body and grants.
CREATE OR REPLACE FUNCTION public.admin_members(p_space uuid, p_numbers boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now timestamptz := private.rules_now();
  v_owner boolean := private.is_owner(p_space);
  v_out jsonb;
begin
  perform private.require_admin(p_space);
  v_out := coalesce((
    select jsonb_agg(row_to_json(x)::jsonb - 'sort_key' order by x.sort_key, x.first_name nulls last)
      from (
        select m.user_id, p.first_name, p.gender, case when v_owner then u.email end as email, m.role, /* OWNER-ONLY */ m.status as membership_status,
               m.created_at as joined_at, p.time_zone,
               f.id as family_id, f.name as family_name,
               b.id as buddy_id, b.first_name as buddy_name,
               r.avg7, r.missed7, blk.blocked, q.quiet_days,
               coalesce(st.xp, 0) as xp, coalesce(st.coins, 0) as coins, coalesce(st.streak, 0) as streak,
               case when m.status = 'active' then private.leave_left(p_space, m.user_id, date_trunc('month', d.today)::date) end as leave_left,
               sub.status as subscription_status, case when v_owner then sub.trial_ends_at end as trial_ends_at, case when v_owner then sub.free_from end as free_from,
               case when v_owner then sub.current_period_end end as current_period_end,
               case when v_owner then sub.grace_ends_at end as grace_ends_at,
               exists (select 1 from public.pardon_reviewers pr where pr.space_id = p_space and pr.user_id = m.user_id and pr.active) as pardon_reviewer,
               private.on_full_pause(p_space, m.user_id) as paused,
               -- MEMBERS-FILTERS: the last day of today's full pause; why there's nothing to tick today; the owner's numbers.
               (select max(pz.end_day) from public.pauses pz
                 where pz.space_id = p_space and pz.user_id = m.user_id and pz.cancelled_at is null
                   and d.today between pz.start_day and pz.end_day) as paused_until,
               case when m.status = 'active' and not exists (
                      select 1 from public.pauses pz where pz.space_id = p_space and pz.user_id = m.user_id and pz.cancelled_at is null
                         and d.today between pz.start_day and pz.end_day)
                    then private.nothing_to_tick(p_space, m.user_id, d.today) end as nothing_to_tick,
               case when v_owner and p_numbers then coalesce(
                 (select c.phone from public.whatsapp_contacts c
                   where c.user_id = m.user_id and c.verified_at is not null and c.stopped_at is null),
                 (select private.whatsapp_e164(r.whatsapp) from public.website_registrations r
                   where r.space_id = p_space and lower(r.email) = lower(u.email) and private.whatsapp_e164(r.whatsapp) is not null
                   order by r.created_at desc limit 1),
                 (select w.phone from private.moved_whatsapp w where w.user_id = m.user_id)) end as whatsapp,
               private.set_up(p_space, m.user_id) as set_up,   -- NEWCOMERS
               case when m.status <> 'active' then 'inactive'
                    when blk.blocked then 'blocked'
                    when r.missed7 >= 3 then 'at_risk'
                    when q.quiet_days >= 3 then 'quiet'
                    else 'on_track' end as status,
               case when m.status <> 'active' then 5 when blk.blocked then 1 when r.missed7 >= 3 then 0
                    when q.quiet_days >= 3 then 2 else 3 end as sort_key
          from public.memberships m
          join public.profiles p on p.id = m.user_id
          left join auth.users u on u.id = m.user_id
          cross join lateral (select private.member_date(p_space, m.user_id) as today offset 0) d
          left join public.buddy_families f on f.id = private.current_family(m.user_id, p_space)
          left join public.profiles b on b.id = private.current_buddy(p_space, m.user_id)
          left join public.member_stats st on st.space_id = p_space and st.user_id = m.user_id
          cross join lateral (
            select floor(avg(dr.pct) filter (where dr.status in ('perfect', 'met', 'missed')))::int as avg7,
                   count(*) filter (where dr.status = 'missed')::int as missed7
              from public.day_results dr
             where dr.space_id = p_space and dr.user_id = m.user_id and dr.day >= d.today - 7 and dr.day < d.today) r
          cross join lateral (
            select exists (select 1 from private.overdue_items(p_space, m.user_id, v_now))
                   or exists (select 1 from public.subscriptions s where s.space_id = p_space and s.user_id = m.user_id
                                and s.status = 'blocked' and s.ended_at is null) as blocked offset 0) blk
          cross join lateral (
            select floor(extract(epoch from v_now - coalesce(
                     (select max(td.ticked_at) from public.task_days td where td.space_id = p_space and td.owner_id = m.user_id),
                     m.created_at)) / 86400)::int as quiet_days offset 0) q
          left join lateral (
            select s.status, s.trial_ends_at, s.free_from, s.current_period_end, s.grace_ends_at
              from public.subscriptions s
             where s.space_id = p_space and s.user_id = m.user_id
             order by (s.ended_at is null) desc, s.created_at desc limit 1) sub on true
         where m.space_id = p_space
      ) x), '[]'::jsonb);
  -- MEMBERS-FILTERS: one line each time the owner's list with numbers is read; how many had one, never a number.
  if v_owner and p_numbers then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (p_space, private.current_user_id(), 'members.whatsapp_listed', 'memberships',
            jsonb_build_object('with_number', (select count(*) from jsonb_array_elements(v_out) e where e ->> 'whatsapp' is not null)));
  end if;
  return v_out;
end;
$function$;
revoke all on function public.admin_members(uuid,boolean) from public, anon, authenticated, service_role;
grant execute on function public.admin_members(uuid,boolean) to authenticated, service_role
;

-- public.begin_membership_payment(uuid,uuid,text,uuid): main's body and grants.
CREATE OR REPLACE FUNCTION public.begin_membership_payment(p_space uuid, p_user uuid, p_email text, p_plan uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_plan public.member_plans;
  v_sub public.subscriptions;
  v_invoice uuid;
  v_payment uuid;
  v_reference text := 'wmt_' || replace(gen_random_uuid()::text, '-', '');
  v_now timestamptz := private.rules_now();
  v_open record;
  v_chosen public.member_plans;
begin
  if p_user is null or not exists (select 1 from public.memberships
                                     where space_id = p_space and user_id = p_user and status = 'active') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  -- Dec-46: owners and admins never pay a membership fee.
  if exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and role in ('owner', 'admin')) then
    raise exception 'exempt' using errcode = 'P0001';
  end if;
  if private.leaving_for_good(p_user) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if private.days_left_after_cancel(p_space, p_user) then raise exception 'already_leaving' using errcode = 'P0001'; end if;
  if coalesce(btrim(p_email), '') = '' then raise exception 'no_email' using errcode = '22023'; end if;

  -- Already paid for more than a week ahead: nothing to pay now (renewals come from the card, PAY-04).
  select * into v_sub from public.subscriptions
   where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended')
   order by created_at desc limit 1;

  -- PAY-07 (audit, 6 Dec): the member pays their own plan's price (the one their trial started on),
  -- not whatever the Space's plan is today. A member with no subscription yet takes the Space's plan.
  -- PLANS-01: a move to a longer plan is charged from the next payment on, so that payment is the new plan's.
  if v_sub.plan_id is not null then
    -- PLANS-01 (Reviewer): switched off, a move already chosen is ignored and her own plan is charged.
    select * into v_plan from public.member_plans where id = coalesce(case when public.feature_enabled('long_plans', v_sub.space_id) then v_sub.next_plan_id end, v_sub.plan_id);
  end if;
  if v_plan.id is null then
    select * into v_plan from public.member_plans where space_id = p_space and active order by created_at limit 1;
  end if;
  -- PLANS-01: a plan chosen in the app (switched off: refused). Only her first payment, after the trial or on
  -- joining, chooses it; after that a longer plan starts at the next payment (choose_next_plan).
  if p_plan is not null then
    if not public.feature_enabled('long_plans', p_space) then raise exception 'plans_off' using errcode = 'P0001'; end if;
    select * into v_chosen from public.member_plans
     where id = p_plan and space_id = p_space and (active or offered) and amount_kobo > 0;
    if v_chosen.id is null then raise exception 'bad_plan' using errcode = '22023'; end if;
    if v_sub.id is null or v_sub.current_period_end is null then
      v_plan := v_chosen;
    elsif v_chosen.id <> v_plan.id then
      raise exception 'plan_change_at_renewal' using errcode = 'P0001';
    end if;
  end if;
  if v_plan.id is null or v_plan.amount_kobo <= 0 then raise exception 'no_plan' using errcode = 'P0001'; end if;
  if v_sub.status = 'active' and v_sub.current_period_end > v_now + interval '7 days' then
    raise exception 'already_paid' using errcode = 'P0001';
  end if;

  -- A-05: one checkout at a time per member and Space. Two starts at once queue on this lock, so the
  -- second sees the first one's pending payment instead of opening another Paystack transaction.
  perform pg_advisory_xact_lock(hashtextextended('a05_checkout:' || p_space::text || ':' || p_user::text, 0));

  -- A card renewal (wmt_r…) is already being charged: paying by hand now would pay twice.
  if exists (select 1 from public.payments
              where space_id = p_space and user_id = p_user and status = 'pending' and reference like 'wmt\_r%'
                and created_at > v_now - interval '1 day') then
    raise exception 'renewal_pending' using errcode = 'P0001';
  end if;

  -- A-05: reuse the member's open checkout from the last 30 minutes (a closed Popup, a second tab,
  -- a double tap) rather than opening a second one that could also be paid.
  select p.id, p.reference, p.amount_kobo, p.currency, p.created_at, p.plan_id, a.access_code into v_open
    from public.payments p
    left join private.checkout_access a on a.payment_id = p.id
   where p.space_id = p_space and p.user_id = p_user and p.kind = 'membership' and p.status = 'pending'
     and p.reference ~ '^wmt_[0-9a-f]{32}$' and p.created_at > now() - interval '30 minutes'
   order by p.created_at desc limit 1;
  if v_open.id is not null then
    if v_open.access_code is not null and v_open.amount_kobo = v_plan.amount_kobo
       and v_open.plan_id is not distinct from v_plan.id then
      return jsonb_build_object('payment_id', v_open.id, 'reference', v_open.reference, 'amount_kobo', v_open.amount_kobo,
                                'currency', v_open.currency, 'access_code', v_open.access_code, 'reused', true);
    end if;
    -- Started under two minutes ago and Paystack hasn't answered it yet: that checkout is still opening.
    if v_open.access_code is null and v_open.created_at > now() - interval '2 minutes' then
      raise exception 'checkout_open' using errcode = 'P0001';
    end if;
    -- Older with no Paystack transaction, or for an old price or another plan: it can't be paid, so close it.
    perform public.abandon_payment(v_open.reference, 'a05: replaced by a new checkout');
  end if;

  insert into public.billing_customers as c (space_id, user_id, email)
  values (p_space, p_user, btrim(p_email))
  on conflict (space_id, user_id) do update set email = excluded.email;

  insert into public.invoices (space_id, user_id, subscription_id, kind, amount_kobo, currency, status, due_at, plan_id)
  values (p_space, p_user, v_sub.id, 'membership', v_plan.amount_kobo, v_plan.currency, 'open', v_now, v_plan.id)
  returning id into v_invoice;

  insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, kind, status, plan_id)
  values (p_space, p_user, v_invoice, v_reference, v_plan.amount_kobo, v_plan.currency, 'membership', 'pending', v_plan.id)
  returning id into v_payment;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_user, 'payment.started', 'payments', v_payment,
          jsonb_build_object('reference', v_reference, 'amount_kobo', v_plan.amount_kobo, 'plan_id', v_plan.id,
                             'interval_months', v_plan.interval_months));

  return jsonb_build_object('payment_id', v_payment, 'reference', v_reference,
                            'amount_kobo', v_plan.amount_kobo, 'currency', v_plan.currency, 'interval_months', v_plan.interval_months);
end;
$function$;
revoke all on function public.begin_membership_payment(uuid,uuid,text,uuid) from public, anon, authenticated, service_role;
grant execute on function public.begin_membership_payment(uuid,uuid,text,uuid) to service_role
;

-- private.newcomer_free_until(uuid,uuid): main's body and grants.
CREATE OR REPLACE FUNCTION private.newcomer_free_until(p_space uuid, p_user uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_plan public.member_plans;
begin
  if exists (select 1 from public.subscriptions where space_id = p_space and user_id = p_user)
     or exists (select 1 from migration.id_map where old_table = 'users' and new_id = p_user)
     or not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active' and role = 'member') then
    return null;
  end if;
  select * into v_plan from public.member_plans where space_id = p_space and active order by created_at desc limit 1;
  if v_plan.id is null or v_plan.amount_kobo = 0 or v_plan.trial_days = 0 then return null; end if;
  return private.lock_at(p_space, p_user, private.member_date(p_space, p_user) + v_plan.trial_days - 1);
end;
$function$;
revoke all on function private.newcomer_free_until(uuid,uuid) from public, anon, authenticated, service_role;

-- private.start_trial(): main's body and grants.
CREATE OR REPLACE FUNCTION private.start_trial()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_plan public.member_plans;
  v_today date;
  v_from date;
begin
  if not new.done then return new; end if;
  -- NEWCOMERS: a practice tick before the first counted day starts the free days on that day, not before it.
  v_from := greatest(new.day, (select r.counts_from from private.rules_first r where r.space_id = new.space_id and r.user_id = new.owner_id));
  -- Already has (or had) a membership of any kind: nothing to start.
  if exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.owner_id) then
    if exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.owner_id and free_waits) then
      perform private.start_kept_free_days(new.space_id, new.owner_id, v_from);
      if v_from > new.day then
        update public.subscriptions set free_from = v_from
         where space_id = new.space_id and user_id = new.owner_id and status not in ('cancelled', 'ended');
      end if;   -- FREE-DAYS
    end if;
    return new;
  end if;
  -- Members only: the Space's owner and admins run it (asked on #27).
  if not exists (select 1 from public.memberships where space_id = new.space_id and user_id = new.owner_id
                    and status = 'active' and role = 'member') then
    return new;
  end if;
  -- Moved from the old app (MG-01): their membership comes with them, never a new trial.
  if exists (select 1 from migration.id_map where old_table = 'users' and new_id = new.owner_id) then return new; end if;
  -- A live tick (today or yesterday's open day), not history.
  v_today := private.member_date(new.space_id, new.owner_id);
  if new.day < v_today - 1 then return new; end if;
  select * into v_plan from public.member_plans where space_id = new.space_id and active order by created_at desc limit 1;
  if v_plan.id is null or v_plan.amount_kobo = 0 or v_plan.trial_days = 0 then return new; end if;

  insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at, free_from)
  values (new.space_id, new.owner_id, v_plan.id, 'trialing',
          private.lock_at(new.space_id, new.owner_id, v_from + v_plan.trial_days - 1), nullif(v_from, new.day));
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (new.space_id, new.owner_id, 'subscription.trial_started', 'profiles', new.owner_id,
          jsonb_build_object('first_day', v_from, 'trial_days', v_plan.trial_days));
  return new;
end;
$function$;
revoke all on function private.start_trial() from public, anon, authenticated, service_role;
drop function if exists public.fee_free_detail(uuid,uuid);
drop function if exists public.my_fee_status(uuid);
drop function if exists private.end_membership_fee(uuid,uuid,uuid);
drop function if exists private.no_fee_ends_on_leaving();
drop function if exists private.no_fee_keeps_out();
drop function if exists private.pays_no_fee(uuid,uuid);
drop function if exists public.set_fee_free(uuid,uuid,boolean,text);

-- ===== 20270222920000_solo =====

-- public.add_family_member(uuid,uuid): main's body and grants.
CREATE OR REPLACE FUNCTION public.add_family_member(p_family uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_space uuid;
begin
  select space_id into v_space from public.buddy_families where id = p_family and archived_at is null;
  if v_space is null then raise exception 'family_not_found'; end if;
  perform private.require_admin(v_space);
  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_family, 0));
  if not exists (select 1 from public.memberships where space_id = v_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member';
  end if;
  if exists (select 1 from public.buddy_family_members where space_id = v_space and user_id = p_user and left_on is null) then
    raise exception 'already_in_a_family';
  end if;
  if (select count(*) from public.buddy_family_members where family_id = p_family and left_on is null) >= 10 then
    raise exception 'family_full';
  end if;
  insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
  values (v_space, p_family, p_user, private.member_today(p_user));
  perform private.family_audit(v_space, 'family.add_member', p_family, jsonb_build_object('user_id', p_user));
end;
$function$;
revoke all on function public.add_family_member(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.add_family_member(uuid,uuid) to authenticated, service_role
;

-- public.missed_days_for_admin(uuid): main's body and grants.
CREATE OR REPLACE FUNCTION public.missed_days_for_admin(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_admin(p_space);
  return jsonb_build_object(
    'missed', (select coalesce(jsonb_agg(jsonb_build_object(
                 'day', r.day, 'pct', r.pct, 'blocked', r.blocked, 'must_missed', r.must_missed, 'reason', private.missed_reason(r),
                 'pardon_open', exists (select 1 from public.pardon_requests q where q.space_id = r.space_id and q.member_id = r.user_id and q.day = r.day and q.status = 'open'),
                 'own', r.user_id = private.current_user_id(),
                 'member', jsonb_build_object('id', r.user_id, 'first_name', p.first_name)) order by r.day desc, p.first_name, r.user_id), '[]'::jsonb)
               from public.day_results r join public.profiles p on p.id = r.user_id
              where r.space_id = p_space and r.status = 'missed' and r.day >= private.member_date(r.space_id, r.user_id) - 31),
    'undone', (with why as (select a.details ->> 'batch' as batch, a.details ->> 'reason' as reason, a.actor_id from public.audit_log a
                             where a.space_id = p_space and a.action = 'missed_day.undone' and a.details ? 'reason' and a.created_at > now() - interval '32 days')
              select coalesce(jsonb_agg(jsonb_build_object('day', u.day, 'reason', w.reason, 'followed', u.followed, 'undone_at', u.undone_at,
                 'by', a.first_name, 'member', jsonb_build_object('id', u.user_id, 'first_name', p.first_name)) order by u.undone_at desc, u.followed, u.day), '[]'::jsonb)
               from public.missed_day_undos u join public.profiles p on p.id = u.user_id left join why w on w.batch = u.batch::text left join public.profiles a on a.id = w.actor_id
              where u.space_id = p_space and u.undone_at > private.rules_now() - interval '31 days'),
    -- SYNC-LATER part B: ticks that reached us after their day's lock, by member and day, for 90 days.
    'late', (select coalesce(jsonb_agg(jsonb_build_object('day', l.day, 'ticks', l.n, 'made_from', l.made_from, 'made_to', l.made_to,
                 'arrived', l.arrived,
                 -- Only what the page shows (Reviewer, c614): the day counts, it's still missed, or nothing.
                 'status', case when r.status in ('met', 'perfect') then 'counts' when r.status = 'missed' then 'missed' end, 'member', jsonb_build_object('id', l.owner_id, 'first_name', p.first_name))
                 order by l.arrived desc, p.first_name), '[]'::jsonb)
               from (select t.owner_id, t.day, count(*)::int as n, min(t.ticked_at) as made_from, max(t.ticked_at) as made_to, max(t.synced_at) as arrived
                       from public.task_days t
                      where t.space_id = p_space and t.synced_at > private.rules_now() - interval '90 days'
                        -- A tick (not an untick), made before its day closed, that reached us after (c614).
                        and t.done and t.ticked_at < private.lock_at(t.space_id, t.owner_id, t.day)
                        and t.synced_at > private.lock_at(t.space_id, t.owner_id, t.day)
                      group by t.owner_id, t.day) l
               join public.profiles p on p.id = l.owner_id
               left join public.day_results r on r.space_id = p_space and r.user_id = l.owner_id and r.day = l.day));
end;
$function$;
revoke all on function public.missed_days_for_admin(uuid) from public, anon, authenticated, service_role;
grant execute on function public.missed_days_for_admin(uuid) to authenticated, service_role
;

-- public.my_day(uuid): main's body and grants.
CREATE OR REPLACE FUNCTION public.my_day(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_tz text;
  v_day date;
  v_lock timestamptz;
  v_standard integer;
  v_next date;
  v_tasks jsonb;
  v_stats jsonb;
  v_family jsonb;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;

  v_tz := private.member_time_zone(p_space, v_user);
  v_day := (v_now at time zone v_tz)::date;
  if v_now < private.lock_at(p_space, v_user, v_day - 1) then
    v_day := v_day - 1;
  end if;
  v_lock := private.lock_at(p_space, v_user, v_day);
  v_standard := coalesce((select daily_standard_pct from public.space_settings where space_id = p_space), 80);
  v_next := (date_trunc('month', v_day) + interval '1 month')::date;

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'title', t.title, 'anchor', t.anchor, 'at_time', to_char(t.at_time, 'HH24:MI'),
           'must', t.must, 'goal_id', t.goal_id, 'pillar', coalesce(g.pillar, 'faith'), 'builtin', t.builtin,
           'done', coalesce(d.done, false))
           order by t.title), '[]'::jsonb)
    into v_tasks
    from private.tasks_on(p_space, v_user, v_day) t
    left join public.goals g on g.id = t.goal_id
    left join public.task_days d on d.task_id = t.id and d.day = v_day;

  select jsonb_build_object('coins', coalesce(m.coins, 0), 'xp', coalesce(m.xp, 0),
                            'streak', coalesce(m.streak, 0), 'best_streak', coalesce(m.best_streak, 0))
    into v_stats
    from (select 1) one
    left join public.member_stats m on m.space_id = p_space and m.user_id = v_user;

  -- The member's current family: everyone in it, with today's progress where they may see it.
  select jsonb_build_object(
           'id', f.id, 'name', f.name,
           'members', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'user_id', fm.user_id, 'first_name', p.first_name, 'me', fm.user_id = v_user,
                      'buddy', exists (select 1 from public.buddy_pairs bp
                                        where bp.family_id = f.id and bp.kind = 'buddy'
                                          and v_user in (bp.member_a, bp.member_b) and fm.user_id in (bp.member_a, bp.member_b)
                                          and fm.user_id <> v_user and bp.started_on <= v_day
                                          and (bp.ended_on is null or v_day < bp.ended_on)),
                      'must_left', case when fm.user_id <> v_user and private.family_sees_day(fm.user_id, p_space) then private.family_must_left(p_space, fm.user_id) end,
                      'pct', case when fm.user_id = v_user or private.family_sees_day(fm.user_id, p_space) then (
                               select case when count(*) = 0 then null
                                           else floor(count(*) filter (where d.done) * 100.0 / count(*))::int end
                                 from private.tasks_on(p_space, fm.user_id, v_day) t
                                 left join public.task_days d on d.task_id = t.id and d.day = v_day)
                             end)
                      order by fm.user_id <> v_user, p.first_name)
               from public.buddy_family_members fm
               join public.profiles p on p.id = fm.user_id
              where fm.family_id = f.id and fm.joined_on <= v_day and (fm.left_on is null or fm.left_on > v_day)), '[]'::jsonb))
    into v_family
    from public.buddy_family_members me
    join public.buddy_families f on f.id = me.family_id
   where me.space_id = p_space and me.user_id = v_user
     and me.joined_on <= v_day and (me.left_on is null or me.left_on > v_day)
   limit 1;

  return jsonb_build_object(
    'day', v_day,
    'now', v_now,
    'lock_at', v_lock,
    'time_zone', v_tz,
    'standard_pct', v_standard,
    'tasks', v_tasks,
    -- MISS-REASON: why the close made it a missed day (null if it isn't one).
    'result', (select jsonb_build_object('status', r.status, 'pct', r.pct, 'reason', private.missed_reason(r)) from public.day_results r
                where r.space_id = p_space and r.user_id = v_user and r.day = v_day),
    'yesterday', (select jsonb_build_object('status', r.status, 'pct', r.pct) from public.day_results r
                   where r.space_id = p_space and r.user_id = v_user and r.day = v_day - 1),
    'stats', v_stats,
    -- This week (Monday to the open day): days on track so far.
    'week', (select jsonb_build_object('on_track', count(*) filter (where r.status in ('met', 'perfect')),
                                       'closed', count(*) filter (where r.status <> 'no_tasks'))   -- NEWCOMERS
               from public.day_results r
              where r.space_id = p_space and r.user_id = v_user
                and r.day >= v_day - (extract(isodow from v_day)::int - 1) and r.day < v_day),
    'family', v_family,
    'rules_first', not private.shows_on(p_space, v_user, v_day + 1),
    'first_day', private.first_counted_day(p_space, v_user),   -- NEWCOMERS
    'prayers_first', private.is_first_prayer_day(p_space, v_user, v_day),   -- FIRST-PRAYERS
    -- EXCUSED-2: her excused period, and the actions it sets aside today.
    'excused', private.excused_state(v_user, v_day),
    'set_aside', private.set_aside_on(p_space, v_user, v_day),
    'has_goals', exists (select 1 from public.goals where space_id = p_space and owner_id = v_user
                          and month = date_trunc('month', v_day)::date and dropped_from is null),
    -- The month-end window is open and next month has no goals yet (C7): plan it.
    'plan_month', case when private.goal_window_open(v_next, v_user)
                         and not exists (select 1 from public.goals where space_id = p_space and owner_id = v_user and month = v_next)
                         and not exists (select 1 from private.month_plans mp where mp.space_id = p_space and mp.user_id = v_user
                                            and mp.month = v_next and mp.planned_at is not null)
                       then v_next
                       else (select mp.month from private.month_plans mp                       -- GOALS-CARRY
                              where mp.space_id = p_space and mp.user_id = v_user and mp.planned_at is null
                                and mp.month between v_day and v_next and private.goal_window_open(mp.month, v_user)) end,
    'plan_carried', exists (select 1 from private.month_plans mp where mp.space_id = p_space and mp.user_id = v_user
                              and mp.planned_at is null and mp.month between v_day and v_next
                              and private.goal_window_open(mp.month, v_user)),
    -- D-06: a day that doesn't count (free, paused or leave), and comeback mode's focus actions.
    'day_off', case
      when exists (select 1 from public.free_days where space_id = p_space and day = v_day) then 'free'
      when exists (select 1 from public.pauses where space_id = p_space and user_id = v_user and cancelled_at is null
                    and v_day between start_day and end_day) then 'paused'
      when exists (select 1 from public.leave_days where space_id = p_space and user_id = v_user and day = v_day and status = 'booked') then 'leave'
    end,
    'focus', (select to_jsonb(c.task_ids) from public.comeback_plans c
               where c.space_id = p_space and c.user_id = v_user and v_day between c.start_day and c.end_day
               order by c.created_at desc limit 1),
    -- D-19: Taraweeh on a Ramadan night. A bonus: on Today and the arc, never in the day's count.
    'bonus', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', t.id, 'title', t.title, 'anchor', t.anchor, 'at_time', null, 'must', false, 'goal_id', null,
                'pillar', 'faith', 'builtin', t.builtin, 'done', coalesce(d.done, false), 'bonus', true)), '[]'::jsonb)
                from private.bonus_on(p_space, v_user, v_day) t
                left join public.task_days d on d.task_id = t.id and d.day = v_day)
  );
end;
$function$;
revoke all on function public.my_day(uuid) from public, anon, authenticated, service_role;
grant execute on function public.my_day(uuid) to authenticated, service_role
;

-- public.nudge_family_member(uuid,uuid): main's body and grants.
CREATE OR REPLACE FUNCTION public.nudge_family_member(p_space uuid, p_member uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_family uuid;
  v_today date;
  v_quiet boolean;
  v_id uuid;
  v_name text;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_member = v_user or not private.shares_family(p_member, p_space) then raise exception 'not_in_your_family' using errcode = 'P0001'; end if;
  v_family := private.current_family(v_user, p_space);
  v_today := private.member_date(p_space, v_user);
  if exists (select 1 from public.family_nudges where from_id = v_user and to_id = p_member and created_at > v_now - interval '2 hours') then
    return 'too_soon';
  end if;
  if (select count(*) from public.family_nudges where from_id = v_user and to_id = p_member
        and (created_at at time zone private.member_time_zone(p_space, v_user))::date = v_today) >= 3 then
    return 'limit';
  end if;
  v_quiet := private.family_sees_day(p_member, p_space) and private.quiet_days(p_space, p_member) >= 2;
  insert into public.family_nudges (space_id, family_id, from_id, to_id, quiet, created_at)
  values (p_space, v_family, v_user, p_member, v_quiet, v_now)
  returning id into v_id;
  select first_name into v_name from public.profiles where id = v_user;
  perform private.queue_notification(p_space, p_member, 'system', 'Your family nudged you',
    left(format(case when private.family_sees_day(p_member, p_space) and private.family_must_left(p_space, p_member) > 0
                       then '%s is checking on you. You have a MUST action left today.'
                       else '%s is checking on you. Open your day and tick one thing.' end, coalesce(v_name, 'Someone')), 200),
    '/today', 'nudge:' || v_user || ':' || v_today, false, 'buddy');
  if v_quiet then
    -- Checking on a quiet family member: 10 XP, once a day per member (C10).
    insert into public.xp_ledger (space_id, user_id, amount, reason, key)
    values (p_space, v_user, 10, 'quiet_check', format('quiet-check:%s:%s', p_member, v_today))
    on conflict do nothing;
  end if;
  return 'sent';
end;
$function$;
revoke all on function public.nudge_family_member(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.nudge_family_member(uuid,uuid) to authenticated, service_role
;

-- private.admin_waiting(uuid,uuid): main's body and grants.
CREATE OR REPLACE FUNCTION private.admin_waiting(p_space uuid, p_user uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with who as (
    select m.role = 'owner' as owner from public.memberships m
     where m.space_id = p_space and m.user_id = p_user and m.status = 'active' and m.role in ('owner', 'admin')
  ), buddies as (
    select count(*) filter (where why = 'pair')::int as pair, count(*) filter (where why = 'paused')::int as paused,
           count(*) filter (where why = 'alone')::int as alone
      from private.no_buddy(p_space)
  )
  select jsonb_build_object(
    -- Reported posts and family messages nobody has looked at, exactly as community_review_queue (Moderation) lists them since
    -- 470000, up to its 50: a row that says 1 opens on 1.
    'reports', least(50,
               (select count(distinct p.id) from public.community_posts p join public.community_reports r on r.post_id = p.id
                  join public.profiles a on a.id = p.author_id
                 where p.space_id = p_space and p.hidden_at is null and r.reviewed_at is null)
             + (select count(distinct m.id) from public.family_posts m join public.family_reports r on r.message_id = m.id
                  join public.profiles a on a.id = m.author_id join public.buddy_families f on f.id = m.family_id
                 where m.space_id = p_space and m.hidden_at is null and r.reviewed_at is null)),
    -- An admin can't confirm their own (review_miss_item), so theirs isn't counted for them.
    'missed', (select count(*) from public.miss_items i where i.space_id = p_space and i.status = 'submitted' and i.owner_id <> p_user),
    'extensions', case when (select owner from who) then
                    (select count(*) from public.extension_requests e where e.space_id = p_space and e.status = 'pending') end,
    'requests', (select count(*) from public.pause_requests r where r.space_id = p_space and r.status = 'waiting')
              + (select count(*) from public.action_requests r where r.space_id = p_space and r.status = 'waiting'),
    -- LAUNCH-EVENING: members with no family, only where the group uses families. Those who run the group aren't counted.
    'no_family', case when (select s.slug = 'wmt' from public.spaces s where s.id = p_space)
                        or exists (select 1 from public.memberships m where m.space_id = p_space and m.status = 'active'
                                     and private.current_family(m.user_id, p_space) is not null)
                      then (select count(*) from public.memberships m where m.space_id = p_space and m.status = 'active'
                              and m.role not in ('owner', 'admin') and private.current_family(m.user_id, p_space) is null
                              and private.set_up(p_space, m.user_id))   -- NEWCOMERS
                      else 0 end,
    'not_set_up', (select count(*) from public.memberships m where m.space_id = p_space and m.status = 'active'
                     and m.role not in ('owner', 'admin') and not private.set_up(p_space, m.user_id)),   -- NEWCOMERS
    'no_buddy', (select pair from buddies),
    'no_buddy_paused', (select paused from buddies),
    'no_buddy_alone', (select alone from buddies),
    'problems', (select count(*) from public.problem_reports r where r.space_id = p_space and r.handled_at is null),
    'shop', case when public.feature_enabled('coin_shop', p_space) then
              (select count(*) from public.shop_redemptions r where r.space_id = p_space and r.status = 'requested') end
  )
  where exists (select 1 from who);
$function$;
revoke all on function private.admin_waiting(uuid,uuid) from public, anon, authenticated, service_role;

-- private.no_buddy(uuid): main's body and grants.
CREATE OR REPLACE FUNCTION private.no_buddy(p_space uuid)
 RETURNS TABLE(user_id uuid, family_id uuid, why text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with free as (
    select m.user_id, private.current_family(m.user_id, p_space) as family_id, p.gender,
           private.on_full_pause(p_space, m.user_id) as paused
      from public.memberships m
      join public.profiles p on p.id = m.user_id
     where m.space_id = p_space and m.status = 'active'
       and private.current_family(m.user_id, p_space) is not null
       and private.current_buddy(p_space, m.user_id) is null
  )
  select f.user_id, f.family_id,
         case when f.paused then 'paused'
              when f.gender is not null and exists (select 1 from free o where o.family_id = f.family_id and o.user_id <> f.user_id
                                                      and not o.paused and o.gender = f.gender) then 'pair'
              -- No gender yet: an admin can set it, and then pair them. That is theirs to do, so it counts.
              when f.gender is null then 'pair'
              else 'alone' end
    from free f;
$function$;
revoke all on function private.no_buddy(uuid) from public, anon, authenticated, service_role;

-- public.set_buddy_pair(uuid,uuid,uuid,text,uuid[]): main's body and grants.
CREATE OR REPLACE FUNCTION public.set_buddy_pair(p_family uuid, p_one uuid, p_two uuid, p_kind text DEFAULT 'buddy'::text, p_ends uuid[] DEFAULT NULL::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_space uuid;
  v_a uuid := least(p_one, p_two);
  v_b uuid := greatest(p_one, p_two);
  v_today date;
  v_gender_a text;
  v_gender_b text;
  v_id uuid;
begin
  select space_id into v_space from public.buddy_families where id = p_family and archived_at is null;
  if v_space is null then raise exception 'family_not_found'; end if;
  perform private.require_admin(v_space);
  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_family, 0));   -- FAMILY-TURNS
  if p_kind not in ('buddy', 'support') then raise exception 'bad_kind'; end if;
  if v_a = v_b then raise exception 'same_person'; end if;
  if (select count(*) from public.buddy_family_members
       where family_id = p_family and user_id in (v_a, v_b) and left_on is null) <> 2 then
    raise exception 'not_in_family';
  end if;
  select gender into v_gender_a from public.profiles where id = v_a;
  select gender into v_gender_b from public.profiles where id = v_b;
  if p_kind = 'buddy' and (v_gender_a is null or v_gender_b is null) then raise exception 'gender_unknown'; end if;
  if p_kind = 'buddy' and v_gender_a <> v_gender_b then raise exception 'mixed_gender_buddies'; end if;

  v_today := private.member_today(v_a);
  if p_kind = 'buddy' then
    -- FAMILY-TURNS: never end a pair the admin wasn't shown.
    if p_ends is not null and exists (
      select 1 from public.buddy_pairs
       where family_id = p_family and kind = 'buddy' and ended_on is null
         and (member_a in (v_a, v_b) or member_b in (v_a, v_b)) and id <> all (p_ends)) then
      raise exception 'pair_changed' using errcode = 'P0001';
    end if;
    update public.buddy_pairs set ended_on = v_today
     where family_id = p_family and kind = 'buddy' and ended_on is null
       and (member_a in (v_a, v_b) or member_b in (v_a, v_b));
  end if;
  insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
  values (v_space, p_family, v_a, v_b, p_kind, v_today)
  returning id into v_id;
  perform private.family_audit(v_space, 'family.set_' || p_kind, p_family, jsonb_build_object('member_a', v_a, 'member_b', v_b));
  return v_id;
end;
$function$;
revoke all on function public.set_buddy_pair(uuid,uuid,uuid,text,uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.set_buddy_pair(uuid,uuid,uuid,text,uuid[]) to authenticated, service_role
;

-- public.move_family_member(uuid,uuid,text): main's body and grants. (#908 had replaced it with a new signature.)
CREATE OR REPLACE FUNCTION public.move_family_member(p_user uuid, p_to uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_space uuid;
  v_from uuid;
  v_tomorrow date := private.member_today(p_user) + 1;
begin
  select space_id into v_space from public.buddy_families where id = p_to and archived_at is null;
  if v_space is null then raise exception 'family_not_found' using errcode = 'P0001'; end if;
  perform private.require_admin(v_space);
  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_to, 0));
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_needed' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.memberships where space_id = v_space and user_id = p_user and status = 'active') then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  select family_id into v_from from public.buddy_family_members
   where space_id = v_space and user_id = p_user and left_on is null;
  if v_from = p_to then raise exception 'already_in_that_family' using errcode = 'P0001'; end if;
  if (select count(*) from public.buddy_family_members where family_id = p_to and left_on is null) >= 10 then
    raise exception 'family_full' using errcode = 'P0001';
  end if;

  if v_from is not null then
    -- A move made earlier today hasn't started yet: undo it rather than end it.
    delete from public.buddy_family_members
     where space_id = v_space and user_id = p_user and left_on is null and joined_on >= v_tomorrow;
    update public.buddy_family_members set left_on = v_tomorrow
     where space_id = v_space and user_id = p_user and left_on is null;
    delete from public.buddy_pairs
     where family_id = v_from and ended_on is null and started_on >= v_tomorrow and p_user in (member_a, member_b);
    update public.buddy_pairs set ended_on = v_tomorrow
     where family_id = v_from and ended_on is null and p_user in (member_a, member_b);
  end if;

  insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
  values (v_space, p_to, p_user, v_tomorrow);
  perform private.family_audit(v_space, 'family.move_member', p_to,
    jsonb_build_object('user_id', p_user, 'from', v_from, 'to', p_to, 'reason', btrim(p_reason)));
end;
$function$;
revoke all on function public.move_family_member(uuid,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.move_family_member(uuid,uuid,text) to authenticated, service_role
;

-- public.remove_family_member(uuid,uuid): main's body and grants. (#908 had replaced it with a new signature.)
CREATE OR REPLACE FUNCTION public.remove_family_member(p_family uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_space uuid;
  v_tomorrow date := private.member_today(p_user) + 1;
begin
  select space_id into v_space from public.buddy_families where id = p_family;
  if v_space is null then raise exception 'family_not_found'; end if;
  perform private.require_admin(v_space);
  update public.buddy_family_members set left_on = v_tomorrow
   where family_id = p_family and user_id = p_user and left_on is null;
  if not found then raise exception 'not_in_family'; end if;
  update public.buddy_pairs set ended_on = v_tomorrow
   where family_id = p_family and ended_on is null and p_user in (member_a, member_b);
  perform private.family_audit(v_space, 'family.remove_member', p_family, jsonb_build_object('user_id', p_user));
end;
$function$;
revoke all on function public.remove_family_member(uuid,uuid) from public, anon, authenticated, service_role;
grant execute on function public.remove_family_member(uuid,uuid) to authenticated, service_role
;
drop function if exists public.move_family_member(uuid,uuid,text,boolean);
drop function if exists public.my_buddy(uuid);
drop function if exists public.pair_buddies(uuid,uuid,uuid,uuid[]);
drop function if exists private.buddy_card(uuid,uuid,boolean);
drop function if exists private.buddy_sees_day(uuid,uuid);
drop function if exists private.settle_buddy_pair(uuid,uuid);
drop function if exists private.shared_place(uuid,uuid,uuid);
drop function if exists public.remove_family_member(uuid,uuid,boolean);
drop function if exists public.set_member_solo(uuid,uuid,boolean);

-- buddy_pairs_select: main's policy (a family reads its own pairs; admins everything).
alter policy buddy_pairs_select on public.buddy_pairs using (((family_id IN ( SELECT private.reader_families() AS reader_families)) OR (space_id IN ( SELECT private.reader_admin_spaces() AS reader_admin_spaces)))
);

commit;

-- Who pays no fee (930000's choices, kept): run this before the undo and keep the list.
-- select f.space_id, f.user_id, f.since, f.set_by from private.fee_free f order by f.space_id, f.since;
