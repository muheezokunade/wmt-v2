-- PAYMENT-EMAIL (Muheez, 31 Dec: "When people start paying, let them receive the payment email"): one email after each membership
-- payment that gave time. What it says and how it looks: docs/engineering/payment-email.md. The sender: workers/notify/src/paymentEmail.ts.
--
-- NOTHING RUNS INSIDE A PAYMENT: no trigger on it, and no payment function is touched. Each minute the sender asks for memberships paid
-- since the start time that have no row in the outbox yet, so it can't slow, block or undo one, and a payment made before this was live
-- isn't left out. Whether the payment gave time, and every date and amount, is worked out as the email goes, from the rows the
-- Membership page reads: a refund or a cancellation in between is seen, and the outbox keeps nothing about money or a person.
--
-- TWO SWITCHES, both off: the flag `payment_email`, and the Worker's own setting (then it doesn't ask at all). Off, nothing goes and
-- nothing is lost. On again, it carries on from the same start time, and nobody gets a second one: one row for each payment, for good.
-- D-08's reminder emails (claim_emails) are separate and stay as they are.
--
-- ORDER: before 997600, and it needs nothing after 997590. It adds one block at the end of export_my_data, whatever other updates put
-- in it, and replaces no function. Undo: scripts/oneoff/2026-12-31-payment-email-undo.sql.
select private.allow_feature_flag('payment_email', 'PAYMENT-EMAIL: off until Muheez turns on the email after a payment');

-- The outbox. Ids, times and a state: no name, address, amount or date of a membership.
create table private.payment_emails (
  id           uuid primary key default gen_random_uuid(),
  -- One email per payment, however many times it's confirmed.
  payment_id   uuid not null unique references public.payments (id) on delete cascade,
  space_id     uuid not null references public.spaces (id) on delete cascade,
  user_id      uuid not null references public.profiles (id) on delete cascade,
  status       text not null default 'waiting'
               check (status in ('waiting', 'sending', 'sent', 'unsure', 'failed', 'skipped')),
  tries        smallint not null default 0,
  queued_at    timestamptz not null default now(),
  next_try_at  timestamptz not null default now(),
  claimed_at   timestamptz,
  sent_at      timestamptz,
  -- Why, in one plain code. Never the mail service's own words, which can carry an address.
  note         text check (note ~ '^[A-Za-z0-9_]{1,40}$')
);
comment on column private.payment_emails.status is
  'unsure: handed to the mail service and no answer came back. It may have gone, so it is never sent again.';
create index payment_emails_waiting on private.payment_emails (next_try_at, queued_at) where status in ('waiting', 'sending');
create index payment_emails_user on private.payment_emails (user_id);
create index payment_emails_claimed on private.payment_emails (claimed_at) where claimed_at is not null;
alter table private.payment_emails enable row level security;
revoke all on private.payment_emails from public, anon, authenticated, service_role;

-- One row. send_from is the setting: memberships paid from then on get an email. hold_until: a rest after the mail service refused us
-- (a bad key, no emails left today).
create table private.payment_email_state (
  only_row    boolean primary key default true check (only_row),
  send_from   timestamptz not null default '2026-12-31 00:00+01',   -- 31 December, midnight in Lagos
  hold_until  timestamptz
);
insert into private.payment_email_state default values;
alter table private.payment_email_state enable row level security;
revoke all on private.payment_email_state from public, anon, authenticated, service_role;

-- What the email says --------------------------------------------------------------------------------------------------
-- The last paid day, as "Paid up to" on Membership: the last day whose lock the paid time reaches. The same rule as lastPaidAt in
-- src/lib/membershipWords.ts (and private.last_paid_day in the waiting 997850): change them together.
create function private.payment_email_last_day(p_space uuid, p_user uuid, p_until timestamptz)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select case when private.lock_at(p_space, p_user, x.d) <= p_until then x.d
              when private.lock_at(p_space, p_user, x.d - 1) <= p_until then x.d - 1
              else x.d - 2 end
    from (select (p_until at time zone private.member_time_zone(p_space, p_user))::date as d) x
$$;
revoke all on function private.payment_email_last_day(uuid, uuid, timestamptz) from public, anon, authenticated;

-- Everything in one payment's email, or {"skip": why} when none should go.
create function private.payment_email_facts(p_payment uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  p public.payments;
  i public.invoices;
  s public.subscriptions;
  v_card public.payment_methods;   -- the card this payment was made with
  v_next_card public.payment_methods;
  v_plan public.member_plans;
  v_now timestamptz := private.rules_now();
  v_tz text;
  v_lock time;
  v_due timestamp;
  v_name text;
  v_email text;
  v_last date;
  v_out jsonb;
begin
  select * into p from public.payments where id = p_payment;
  if p.id is null or p.user_id is null then return '{"skip":"gone"}'; end if;
  if p.status <> 'success' then return '{"skip":"refunded"}'; end if;
  -- A second checkout, or one that came after cancelling.
  if p.kind <> 'membership' or private.gave_no_month(p.id) then return '{"skip":"no_time"}'; end if;
  select * into i from public.invoices where id = p.invoice_id;
  if i.period_start is null or i.period_end is null then return '{"skip":"no_time"}'; end if;
  if exists (select 1 from public.profiles where id = p.user_id and deletion_requested_at is not null) then return '{"skip":"leaving"}'; end if;
  select nullif(btrim(x.first_name), ''), u.email into v_name, v_email
    from public.profiles x join auth.users u on u.id = x.id where x.id = p.user_id;
  if v_email is null or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' then return '{"skip":"no_address"}'; end if;
  if not exists (select 1 from public.memberships m where m.space_id = p.space_id and m.user_id = p.user_id and m.status = 'active') then
    return '{"skip":"away"}';
  end if;
  if private.pays_no_fee(p.space_id, p.user_id) then return '{"skip":"no_fee"}'; end if;
  -- The membership the page shows (fetchMembershipNow): the latest that hasn't ended.
  select * into s from public.subscriptions where space_id = p.space_id and user_id = p.user_id and status <> 'ended'
   order by created_at desc limit 1;
  if s.id is null or s.status not in ('active', 'cancelled') or s.current_period_end is null or s.current_period_end <= v_now then
    return '{"skip":"not_current"}';
  end if;

  v_tz := private.member_time_zone(p.space_id, p.user_id);
  v_lock := coalesce((select lock_time from public.space_settings where space_id = p.space_id), time '23:00');
  v_last := private.payment_email_last_day(p.space_id, p.user_id, s.current_period_end);
  select * into v_card from public.payment_methods where id = p.payment_method_id;
  v_out := jsonb_build_object(
    'email', v_email, 'name', v_name,
    'amount_kobo', p.amount_kobo, 'currency', p.currency,
    -- As apply_payment_success: a payment with no plan bought one month.
    'months', coalesce((select interval_months from public.member_plans where id = p.plan_id), 1),
    'paid_on', (coalesce(p.paid_at, p.verified_at) at time zone v_tz)::date,
    'channel', p.channel, 'by_hand', p.recorded_manually,
    'card', case when p.channel = 'card' and v_card.last4 is not null
                 then jsonb_build_object('brand', nullif(btrim(v_card.card_brand), ''), 'last4', v_card.last4) end,
    'from', private.payment_email_last_day(p.space_id, p.user_id, i.period_start) + 1,
    'to', private.payment_email_last_day(p.space_id, p.user_id, i.period_end),
    'paid_up_to', v_last,
    -- Paid before their first check-in: the free days, and every date after them, start with it (start_kept_free_days).
    'free_days_waiting', case when s.free_waits then
      (select trial_days from public.member_plans where space_id = p.space_id and active order by created_at desc limit 1) end);

  if s.status = 'cancelled' or s.cancel_at_period_end or s.next_charge_at is null then
    -- Never a day that has passed (accessTo).
    return v_out || jsonb_build_object('ends_on', greatest(v_last, (v_now at time zone v_tz)::date));
  end if;

  -- What claim_renewals would charge: a longer plan they've chosen starts with the next payment, while longer plans are on.
  select * into v_plan from public.member_plans
   where id = coalesce(case when public.feature_enabled('long_plans', s.space_id) then s.next_plan_id end, s.plan_id);
  -- And what it would charge it to. An expired card counts as none: a card works to the end of its month, which is the member's
  -- own midnight. (cardExpiry on the page counts in UTC, so a payment due as the 1st begins in Lagos misses it by an hour.)
  select m.* into v_next_card from public.payment_methods m join public.billing_customers c on c.id = m.customer_id
   where m.id = s.payment_method_id and m.reusable and m.disabled_at is null and c.email <> ''
     and (m.exp_month is null or m.exp_year is null
          or make_timestamp(m.exp_year, m.exp_month, 1, 0, 0, 0) + interval '1 month' > greatest(s.next_charge_at, v_now) at time zone v_tz);
  v_due := s.next_charge_at at time zone v_tz;
  return v_out || jsonb_build_object('next', jsonb_build_object(
    'on', v_due::date,
    -- PAID-UP-TO: due at the lock, the hour is said, so it isn't read as paying again for a day already paid (dueOn).
    'at', case when date_trunc('minute', v_due)::time = date_trunc('minute', v_lock) then to_char(v_lock, 'HH24:MI') end,
    'amount_kobo', v_plan.amount_kobo, 'currency', v_plan.currency, 'months', v_plan.interval_months,
    'new_plan', v_plan.id <> s.plan_id,
    -- The group's own days to pay, from the one place that sets them.
    'days', (private.fee_deadline(s.space_id, s.user_id, s.next_charge_at) at time zone v_tz)::date - v_due::date
            - case when v_lock <= time '02:00' then 1 else 0 end,
    'card', case when v_next_card.id is not null
                 then jsonb_build_object('brand', nullif(btrim(v_next_card.card_brand), ''), 'last4', v_next_card.last4) end));
end;
$$;
revoke all on function private.payment_email_facts(uuid) from public, anon, authenticated;

-- The sender (service role only) -----------------------------------------------------------------------------------------
-- p_daily: how many may go in a day (UTC, as the mail service counts), so sign-in codes keep the rest. The others wait, oldest first.
-- p_only: on staging, the one address that may be emailed. Its other members are made up.
create function public.claim_payment_emails(p_limit integer default 2, p_daily integer default 100, p_only text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := private.rules_now();
  v_room integer;
  v_facts jsonb;
  v_out jsonb := '[]';
  e record;
begin
  if not coalesce((select enabled from public.platform_flags where key = 'payment_email'), false) then return v_out; end if;
  -- One claim at a time, so two can't both use the last of the day.
  if not pg_try_advisory_xact_lock(hashtextextended('claim_payment_emails', 0)) then return v_out; end if;
  -- Handed over and never heard of again: it may have gone, so it isn't sent a second time.
  update private.payment_emails set status = 'unsure', note = 'no_report' where status = 'sending' and claimed_at < v_now - interval '10 minutes';
  -- Payments with no row yet. Those moved from the old app were paid there ('legacy-…'), whenever they were confirmed.
  insert into private.payment_emails (payment_id, space_id, user_id, queued_at, next_try_at)
  select p.id, p.space_id, p.user_id, v_now, v_now
    from public.payments p
   where p.kind = 'membership' and p.status = 'success' and p.user_id is not null
     and coalesce(p.paid_at, p.verified_at) >= (select send_from from private.payment_email_state)
     and (p.recorded_manually or p.reference not like 'legacy-%')
     and public.feature_enabled('payment_email', p.space_id)
     and (p_only is null or exists (select 1 from auth.users u where u.id = p.user_id and lower(u.email) = lower(p_only)))
     and not exists (select 1 from private.payment_emails x where x.payment_id = p.id)
  on conflict (payment_id) do nothing;
  if (select hold_until from private.payment_email_state) > v_now then return v_out; end if;
  v_room := least(greatest(p_limit, 0), 10, greatest(p_daily, 0) - (
    select count(*) from private.payment_emails
     where status in ('sending', 'sent', 'unsure') and claimed_at >= date_trunc('day', v_now at time zone 'UTC') at time zone 'UTC'))::integer;
  if v_room <= 0 then return v_out; end if;
  for e in
    select x.id, x.payment_id from private.payment_emails x join public.payments p on p.id = x.payment_id
     where x.status = 'waiting' and x.next_try_at <= v_now
       and (p_only is null or exists (select 1 from auth.users u where u.id = x.user_id and lower(u.email) = lower(p_only)))
       and public.feature_enabled('payment_email', x.space_id)
       and exists (select 1 from public.spaces g where g.id = x.space_id and g.status = 'active')   -- a closed group's dates stand still
     order by coalesce(p.paid_at, p.verified_at), x.id
     limit 50
     for update of x skip locked
  loop
    exit when jsonb_array_length(v_out) >= v_room;
    begin
      v_facts := private.payment_email_facts(e.payment_id);
    exception when others then
      -- One that can't be worked out never holds up the rest.
      v_facts := jsonb_build_object('skip', 'error_' || sqlstate);
    end;
    if v_facts ? 'skip' then
      update private.payment_emails set status = 'skipped', note = v_facts ->> 'skip' where id = e.id;
    else
      update private.payment_emails set status = 'sending', claimed_at = v_now, note = null where id = e.id;
      v_out := v_out || jsonb_build_array(v_facts || jsonb_build_object('id', e.id));
    end if;
  end loop;
  return v_out;
end;
$$;

-- p_result: sent     the mail service took it. Never sent again.
--           refused  it said no this time: again after 5 minutes, 30 minutes, 2 hours and 12 hours, then no more.
--           hold     it isn't about this email (the key, the day's allowance): it waits, and so does everything else, for an hour.
--           unsure   no answer. It may have gone, so it isn't sent again.
create function public.report_payment_email(p_id uuid, p_result text, p_code text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := private.rules_now();
  v_code text := case when p_code ~ '^[A-Za-z0-9_]{1,40}$' then p_code end;
  c_waits constant interval[] := array['5 minutes', '30 minutes', '2 hours', '12 hours']::interval[];
begin
  if p_result is null or p_result not in ('sent', 'refused', 'hold', 'unsure') then raise exception 'bad_result' using errcode = '22023'; end if;
  if p_result = 'sent' then
    update private.payment_emails set status = 'sent', sent_at = v_now, note = null where id = p_id and status in ('sending', 'unsure');
    return;
  end if;
  update private.payment_emails e
     set status = case when p_result = 'unsure' then 'unsure'
                       when p_result = 'refused' and e.tries >= 4 then 'failed'
                       else 'waiting' end,
         tries = case when p_result = 'hold' then e.tries else e.tries + 1 end,
         next_try_at = case p_result when 'refused' then v_now + c_waits[least(e.tries + 1, 4)] when 'hold' then v_now + interval '1 hour'
                                     else e.next_try_at end,
         note = v_code
   where e.id = p_id and e.status = 'sending';
  if found and p_result = 'hold' then update private.payment_email_state set hold_until = v_now + interval '1 hour'; end if;
end;
$$;
revoke all on function public.claim_payment_emails(integer, integer, text), public.report_payment_email(uuid, text, text) from public, anon, authenticated;
grant execute on function public.claim_payment_emails(integer, integer, text), public.report_payment_email(uuid, text, text) to service_role;

-- Download my data: which payments an email went out for, and when. (Deleting an account takes the rows with it.)
do $patch$
declare
  def text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  c_end constant text := '  return v_out;' || chr(10) || 'end;';
begin
  if (length(def) - length(replace(def, c_end, ''))) / length(c_end) <> 1 then
    raise exception 'PAYMENT-EMAIL: export_my_data is not what we expect; nothing was changed';
  end if;
  execute replace(def, c_end,
    '  v_out := v_out || jsonb_build_object(''payment_emails'', (   -- PAYMENT-EMAIL' || chr(10) ||
    '    select coalesce(jsonb_agg(jsonb_build_object(''payment_id'', e.payment_id, ''status'', e.status, ''queued_at'', e.queued_at,' || chr(10) ||
    '                                                 ''sent_at'', e.sent_at) order by e.queued_at), ''[]''::jsonb)' || chr(10) ||
    '      from private.payment_emails e where e.user_id = v_user));' || chr(10) || c_end);
end $patch$;
