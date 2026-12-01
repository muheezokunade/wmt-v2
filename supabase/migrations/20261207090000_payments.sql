-- PAY-01: the payments schema (01 Engineering Design 6 and 8; 07 App Spec C19).
--
-- Paystack, embedded: the app starts a payment through a Worker, Paystack's webhook confirms
-- it, and our own engine renews on saved card authorizations (PAY-02 to PAY-05). This migration
-- only holds the records; no keys, no Paystack calls.
--
--   - Money is kobo, as bigint (NGN 5,000 = 500000). Currency is 'NGN' unless stated.
--   - Members read their own billing rows; the Space's owner and admins read everyone's (A-03).
--     Nobody writes through the API: Workers write with the service role, the functions in
--     PAY-02 to PAY-08 do the rest. webhook_events (raw Paystack payloads) is never readable
--     by members.
--   - Paystack references and event ids are unique, so a retried webhook or a double click
--     can't record a payment twice (PAY-03, PAY-08).
--   - Composite keys keep every row in one Space (01 5.5).
--   - Card details are never stored: only Paystack's authorization code, the brand, the last
--     four digits and the expiry, which Paystack returns.
--
-- Production gets this only through the migrations workflow from main, like every migration.

create type public.subscription_status as enum (
  'trialing',     -- 10-day trial, no card (DEC-20)
  'active',       -- paid up to current_period_end
  'past_due',     -- a renewal failed; 5 days' grace (DEC-20)
  'blocked',      -- grace over: ticking blocked, blocked days are missed (DEC-21)
  'paused',       -- DEC-24
  'cancelled',    -- runs to period end, then ends (PAY-06)
  'ended'
);
create type public.payment_status as enum ('pending', 'success', 'failed', 'abandoned', 'reversed');
create type public.payment_kind as enum ('membership', 'early_exit', 'other');
create type public.payment_channel as enum ('card', 'bank_transfer', 'ussd', 'bank', 'mobile_money', 'qr', 'other');

-- One Paystack customer per member per Space ------------------------------------------------
create table public.billing_customers (
  id                     uuid primary key default gen_random_uuid(),
  space_id               uuid not null references public.spaces (id) on delete cascade,
  user_id                uuid not null references public.profiles (id) on delete cascade,
  paystack_customer_code text unique,                 -- CUS_xxx, once Paystack has created it
  email                  text not null,               -- the email Paystack bills; from sign-in
  created_at             timestamptz not null default now(),
  constraint billing_customers_space_user_key unique (space_id, user_id),
  constraint billing_customers_id_space_key unique (id, space_id)
);

-- Saved card authorizations, for renewals (01 8.3) -----------------------------------------
create table public.payment_methods (
  id                 uuid primary key default gen_random_uuid(),
  space_id           uuid not null,
  customer_id        uuid not null,
  authorization_code text not null unique,            -- AUTH_xxx: charge again with this; not a card number
  signature          text,                            -- Paystack's card signature, to spot the same card twice
  channel            public.payment_channel not null default 'card',
  card_brand         text,
  last4              text check (last4 ~ '^[0-9]{4}$'),
  exp_month          smallint check (exp_month between 1 and 12),
  exp_year           smallint check (exp_year between 2020 and 2100),
  bank               text,
  reusable           boolean not null default false,  -- only reusable authorizations can renew
  is_default         boolean not null default false,
  created_at         timestamptz not null default now(),
  disabled_at        timestamptz,
  foreign key (customer_id, space_id) references public.billing_customers (id, space_id) on delete cascade
);
create unique index payment_methods_one_default on public.payment_methods (customer_id) where is_default and disabled_at is null;

-- The plan a Space sells (WMT: NGN 5,000 a month, 10-day trial; PAY-07 reads space_settings) --
create table public.member_plans (
  id              uuid primary key default gen_random_uuid(),
  space_id        uuid not null references public.spaces (id) on delete cascade,
  name            text not null check (char_length(btrim(name)) between 2 and 60),
  amount_kobo     bigint not null check (amount_kobo >= 0),
  currency        text not null default 'NGN' check (currency ~ '^[A-Z]{3}$'),
  interval_months smallint not null default 1 check (interval_months between 1 and 12),
  trial_days      smallint not null default 0 check (trial_days between 0 and 30),
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  constraint member_plans_id_space_key unique (id, space_id)
);

-- A member's membership, our own renewal engine (01 8.3: not Paystack Subscriptions) --------
create table public.subscriptions (
  id                    uuid primary key default gen_random_uuid(),
  space_id              uuid not null,
  user_id               uuid not null references public.profiles (id) on delete cascade,
  plan_id               uuid not null,
  payment_method_id     uuid references public.payment_methods (id) on delete set null,
  status                public.subscription_status not null default 'trialing',
  trial_ends_at         timestamptz,
  current_period_start  timestamptz,
  current_period_end    timestamptz,
  next_charge_at        timestamptz,                  -- the member's own renewal date (DEC-20)
  failed_attempts       smallint not null default 0 check (failed_attempts between 0 and 10),
  grace_ends_at         timestamptz,                  -- 5 days after a failed charge (DEC-20)
  paused_from           date,
  paused_until          date,
  cancel_at_period_end  boolean not null default false,
  cancelled_at          timestamptz,
  ended_at              timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  foreign key (plan_id, space_id) references public.member_plans (id, space_id),
  constraint subscriptions_id_space_key unique (id, space_id),
  constraint subscriptions_period check (current_period_end is null or current_period_start is null or current_period_end > current_period_start),
  constraint subscriptions_pause check (paused_until is null or paused_from is null or paused_until > paused_from)
);
-- One live membership per member per Space.
create unique index subscriptions_one_live on public.subscriptions (space_id, user_id)
  where status not in ('cancelled', 'ended');
create index subscriptions_next_charge_idx on public.subscriptions (next_charge_at) where status in ('active', 'past_due');

create trigger subscriptions_updated_at before update on public.subscriptions
  for each row execute function private.set_updated_at();

-- What is owed, period by period ---------------------------------------------------------
create table public.invoices (
  id              uuid primary key default gen_random_uuid(),
  space_id        uuid not null,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  subscription_id uuid,
  kind            public.payment_kind not null default 'membership',
  amount_kobo     bigint not null check (amount_kobo >= 0),
  currency        text not null default 'NGN' check (currency ~ '^[A-Z]{3}$'),
  period_start    timestamptz,
  period_end      timestamptz,
  status          text not null default 'open' check (status in ('open', 'paid', 'void', 'uncollectible')),
  due_at          timestamptz,
  paid_at         timestamptz,
  created_at      timestamptz not null default now(),
  foreign key (subscription_id, space_id) references public.subscriptions (id, space_id),
  constraint invoices_id_space_key unique (id, space_id)
);
create index invoices_user_idx on public.invoices (user_id, created_at desc);

-- Every Paystack transaction, started by a Worker (01 8.3) --------------------------------
create table public.payments (
  id                  uuid primary key default gen_random_uuid(),
  space_id            uuid not null,
  user_id             uuid not null references public.profiles (id) on delete cascade,
  invoice_id          uuid,
  reference           text not null unique check (char_length(reference) between 6 and 100),  -- ours, sent to Paystack
  amount_kobo         bigint not null check (amount_kobo > 0),
  currency            text not null default 'NGN' check (currency ~ '^[A-Z]{3}$'),
  kind                public.payment_kind not null default 'membership',
  status              public.payment_status not null default 'pending',
  channel             public.payment_channel,
  paystack_id         bigint unique,                  -- Paystack's transaction id
  fees_kobo           bigint check (fees_kobo >= 0),  -- WMT bears it on its own membership (DEC-02)
  gateway_response    text,
  payment_method_id   uuid references public.payment_methods (id) on delete set null,
  paid_at             timestamptz,
  verified_at         timestamptz,                    -- checked with Paystack's verify endpoint (PAY-03)
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  foreign key (invoice_id, space_id) references public.invoices (id, space_id),
  constraint payments_id_space_key unique (id, space_id),
  constraint payments_success_is_verified check (status <> 'success' or (paid_at is not null and verified_at is not null))
);
create index payments_user_idx on public.payments (user_id, created_at desc);

create trigger payments_updated_at before update on public.payments
  for each row execute function private.set_updated_at();

create table public.refunds (
  id                 uuid primary key default gen_random_uuid(),
  space_id           uuid not null,
  payment_id         uuid not null,
  amount_kobo        bigint not null check (amount_kobo > 0),
  status             text not null default 'pending' check (status in ('pending', 'processed', 'failed')),
  reason             text check (char_length(reason) <= 500),
  paystack_refund_id bigint unique,
  requested_by       uuid references public.profiles (id) on delete set null,
  created_at         timestamptz not null default now(),
  processed_at       timestamptz,
  foreign key (payment_id, space_id) references public.payments (id, space_id)
);

-- Raw Paystack webhooks, stored before processing; never readable by members (01 8.3) --------
create table public.webhook_events (
  id             uuid primary key default gen_random_uuid(),
  space_id       uuid references public.spaces (id) on delete set null,   -- once matched to a payment
  provider       text not null default 'paystack' check (provider in ('paystack')),
  event          text not null,                       -- e.g. charge.success
  event_key      text not null,                       -- event + Paystack reference/id: replays are ignored
  signature_ok   boolean not null,
  payload        jsonb not null,
  received_at    timestamptz not null default now(),
  processed_at   timestamptz,
  error          text,
  constraint webhook_events_key unique (provider, event_key)
);
create index webhook_events_unprocessed_idx on public.webhook_events (received_at) where processed_at is null;

-- Payments can't be quietly changed: amounts and references never change after they're written.
create function private.payments_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.amount_kobo <> old.amount_kobo or new.reference <> old.reference or new.user_id <> old.user_id
     or new.space_id <> old.space_id or new.currency <> old.currency then
    raise exception 'payment_fields_are_fixed' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger payments_fixed_fields before update on public.payments
  for each row execute function private.payments_guard();
revoke execute on function private.payments_guard() from public, anon, authenticated;

-- RLS ------------------------------------------------------------------------------------------
alter table public.billing_customers enable row level security;
alter table public.payment_methods enable row level security;
alter table public.member_plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.invoices enable row level security;
alter table public.payments enable row level security;
alter table public.refunds enable row level security;
alter table public.webhook_events enable row level security;

revoke all on public.billing_customers, public.payment_methods, public.member_plans, public.subscriptions,
  public.invoices, public.payments, public.refunds, public.webhook_events from public, anon, authenticated;

-- Members read their own; the Space's owner and admins read their Space's (A-03).
grant select on public.billing_customers, public.subscriptions, public.invoices, public.payments, public.refunds to authenticated;
grant select (id, space_id, customer_id, channel, card_brand, last4, exp_month, exp_year, bank, reusable, is_default, created_at, disabled_at)
  on public.payment_methods to authenticated;   -- never the authorization code or signature
grant select on public.member_plans to authenticated;

create policy billing_customers_select on public.billing_customers for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));
create policy payment_methods_select on public.payment_methods for select to authenticated
  using (exists (select 1 from public.billing_customers c
                  where c.id = customer_id and c.user_id = (select private.current_user_id()))
         or private.has_role(space_id, '{owner,admin}'));
create policy member_plans_select on public.member_plans for select to authenticated
  using (private.is_member(space_id));
create policy subscriptions_select on public.subscriptions for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));
create policy invoices_select on public.invoices for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));
create policy payments_select on public.payments for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));
create policy refunds_select on public.refunds for select to authenticated
  using (private.has_role(space_id, '{owner,admin}')
         or exists (select 1 from public.payments p where p.id = payment_id and p.user_id = (select private.current_user_id())));
-- webhook_events: no grants and no policies for members, ever.

-- WMT's plan, from its settings (F-10): NGN 5,000 a month, 10-day trial (C19, DEC-20).
insert into public.member_plans (space_id, name, amount_kobo, interval_months, trial_days)
select s.id, 'WMT membership', ss.membership_fee_kobo, 1, ss.trial_days
  from public.spaces s join public.space_settings ss on ss.space_id = s.id
 where s.slug = 'wmt'
   and not exists (select 1 from public.member_plans p where p.space_id = s.id);
