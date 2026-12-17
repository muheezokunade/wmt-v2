-- MT-03 (#27, 17 Dec): what the platform owes a Space's owner, and paying it out. Off until Muheez turns it on
-- (platform_flags.owner_payouts; a missing row is off), and the Worker sends in Paystack test mode only.
--   * What's owed is worked out from the payments themselves: each membership payment, less Paystack's fee and
--     less refunds, seven days after it was paid. What earlier payouts covered is taken off, so a payment is paid
--     out once, and a refund or chargeback that comes later is taken from the next payout.
--   * A fee recorded by hand isn't owed: that money never reached Paystack. WMT's own Space isn't paid out.
--   * One person prepares, another approves (Muheez, 17 Dec: "Shukrah prepares, I approve"). Who may is a list of named
--     people, platform_staff, not a role in any Space: a WMT admin who isn't on it can do neither, nor see a payout.
--     A preparer can only prepare. An approver approves and sends, and can prepare, but never approves their own.
--     Both need the second sign-in step, and neither can be an owner of the Space being paid.
--   * The list starts empty and nothing in the app writes to it. Muheez adds people himself, in the SQL editor:
--     insert into public.platform_staff (user_id, role) values ('<their user id>', 'approver');   or 'preparer'
--   * One payout at a time per Space. A failed or reversed transfer, or a cancelled payout, puts the money back to owed.
--   * Never stored: a full account number. Paystack keeps it; here there's its last four digits and Paystack's code.
--     A new account can't be paid for 24 hours, so a hijacked sign-in can't redirect a payout at once.
--   * Every step is in audit_log.

-- MT-04's function: one more allowed name, off, and every other flag stays as it is.
select private.allow_feature_flag('owner_payouts', 'MT-03: off until Muheez decides how owners are paid (Dec-55)');

create function private.payouts_on() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_flags where key = 'owner_payouts' and enabled)
$$;
create table public.platform_staff (
  user_id   uuid not null references public.profiles (id) on delete cascade,
  role      text not null check (role in ('approver', 'preparer')),
  added_at  timestamptz not null default now(),
  primary key (user_id, role)
);
alter table public.platform_staff enable row level security;
revoke all on public.platform_staff from public, anon, authenticated, service_role;

create function private.staff_is(p_user uuid, p_roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_staff where user_id = p_user and role = any (p_roles))
$$;
-- The signed-in person, at the second sign-in step.
create function private.is_platform_staff(p_roles text[]) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.mfa_verified() and private.staff_is(private.current_user_id(), p_roles)
$$;
-- Who was put on the list or taken off, and when. WMT's own Space's log.
create function private.platform_staff_log() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.platform_staff := case when tg_op = 'INSERT' then new else old end;
begin
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values ((select id from public.spaces where slug = 'wmt'), private.current_user_id(), case when tg_op = 'INSERT' then 'platform_staff.added' else 'platform_staff.removed' end,
          'platform_staff', r.user_id, jsonb_build_object('role', r.role));
  return null;
end;
$$;
create trigger platform_staff_log after insert or delete on public.platform_staff for each row execute function private.platform_staff_log();
create function private.platform_staff_fixed() returns trigger
language plpgsql set search_path = '' as $$ begin raise exception 'remove the row and add a new one' using errcode = 'P0001'; end; $$;
create trigger platform_staff_fixed before update on public.platform_staff for each row execute function private.platform_staff_fixed();

-- The payout would go to this person: they own the Space, whatever else they are.
create function private.owns_space(p_space uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active' and role = 'owner')
$$;

create table public.space_payout_accounts (
  space_id        uuid primary key references public.spaces (id) on delete cascade,
  bank_name       text not null check (char_length(btrim(bank_name)) between 2 and 80),
  account_name    text not null check (char_length(btrim(account_name)) between 2 and 120),
  account_last4   text not null check (account_last4 ~ '^[0-9]{4}$'),
  recipient_code  text not null check (recipient_code ~ '^RCP_[A-Za-z0-9]{6,40}$'),
  usable_from     timestamptz not null,
  updated_by      uuid,
  updated_at      timestamptz not null default now()
);

create table public.space_payouts (
  id              uuid primary key default gen_random_uuid(),
  space_id        uuid not null references public.spaces (id),          -- money history: a Space with payouts can't be deleted
  reference       text not null unique default 'wmt_pay_' || replace(gen_random_uuid()::text, '-', '') check (reference ~ '^wmt_pay_[0-9a-f]{32}$'),
  amount_kobo     bigint not null check (amount_kobo > 0),
  currency        text not null default 'NGN' check (currency ~ '^[A-Z]{3}$'),
  status          text not null default 'prepared' check (status in ('prepared', 'approved', 'sending', 'paid', 'failed', 'reversed', 'cancelled')),
  prepared_by     uuid not null,
  prepared_at     timestamptz not null default now(),
  approved_by     uuid,
  approved_at     timestamptz,
  sent_at         timestamptz,
  finished_at     timestamptz,
  recipient_code  text,
  account_last4   text,
  transfer_code   text,
  detail          text check (char_length(detail) <= 300),
  constraint space_payouts_two_people check (approved_by is null or approved_by <> prepared_by)
);
create unique index space_payouts_one_open on public.space_payouts (space_id) where status in ('prepared', 'approved', 'sending');
create index space_payouts_space on public.space_payouts (space_id, prepared_at desc);

-- What each payout covers. Positive: owed for a payment. Negative: taken back for a refund after it was paid out.
create table public.space_payout_items (
  payout_id    uuid not null references public.space_payouts (id) on delete cascade,
  space_id     uuid not null,
  payment_id   uuid not null,
  amount_kobo  bigint not null check (amount_kobo <> 0),
  primary key (payout_id, payment_id),
  -- Payment records go after 6 years (Dec-32); the payout itself stays.
  foreign key (payment_id, space_id) references public.payments (id, space_id) on delete cascade
);
create index space_payout_items_payment on public.space_payout_items (payment_id, space_id);

alter table public.space_payout_accounts enable row level security;
alter table public.space_payouts enable row level security;
alter table public.space_payout_items enable row level security;
revoke all on public.space_payout_accounts, public.space_payouts, public.space_payout_items from public, anon, authenticated;
-- The recipient code is Paystack's handle on a bank account: the Worker needs it, people don't.
grant select (space_id, bank_name, account_name, account_last4, usable_from, updated_at) on public.space_payout_accounts to authenticated;
grant select (id, space_id, reference, amount_kobo, currency, status, prepared_by, prepared_at, approved_by, approved_at, sent_at, finished_at, account_last4, detail)
  on public.space_payouts to authenticated;
grant select on public.space_payout_items to authenticated;
grant all on public.space_payout_accounts, public.space_payouts, public.space_payout_items to service_role;
create policy space_payout_accounts_select on public.space_payout_accounts for select to authenticated
  using (private.has_role(space_id, '{owner}') or (select private.is_platform_staff('{approver,preparer}')));
create policy space_payouts_select on public.space_payouts for select to authenticated
  using (private.has_role(space_id, '{owner}') or (select private.is_platform_staff('{approver,preparer}')));
create policy space_payout_items_select on public.space_payout_items for select to authenticated
  using (private.has_role(space_id, '{owner}') or (select private.is_platform_staff('{approver,preparer}')));

-- Payment by payment: what's still owed (or to take back) now.
create function private.payout_owed(p_space uuid, p_at timestamptz)
returns table (payment_id uuid, amount_kobo bigint)
language sql
stable
security definer
set search_path = ''
as $$
  with covered as (
    select i.payment_id, sum(i.amount_kobo) as kobo
      from public.space_payout_items i join public.space_payouts o on o.id = i.payout_id
     where i.space_id = p_space and o.status in ('prepared', 'approved', 'sending', 'paid')
     group by i.payment_id
  ), due as (
    select p.id, c.kobo as covered,
           case when p.status = 'success'
                then greatest(0, p.amount_kobo - coalesce(p.fees_kobo, 0)
                     - coalesce((select sum(r.amount_kobo) from public.refunds r where r.payment_id = p.id and r.status = 'processed'), 0))
                else 0 end as net
      from public.payments p left join covered c on c.payment_id = p.id
     where p.space_id = p_space and p.kind = 'membership' and p.currency = 'NGN' and not p.recorded_manually
       and (c.payment_id is not null or (p.status = 'success' and p.paid_at <= p_at - interval '7 days'))
  )
  select id, (net - coalesce(covered, 0))::bigint from due where net - coalesce(covered, 0) <> 0
$$;

create function public.payout_balance(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.has_role(p_space, '{owner}') or private.is_platform_staff('{approver,preparer}')) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not private.payouts_on() then return null; end if;
  return jsonb_build_object(
    'owed_kobo', (select coalesce(sum(amount_kobo), 0) from private.payout_owed(p_space, private.rules_now())),
    'payments', (select count(*) from private.payout_owed(p_space, private.rules_now())),
    'paid_kobo', (select coalesce(sum(amount_kobo), 0) from public.space_payouts where space_id = p_space and status = 'paid'),
    'open', (select jsonb_build_object('id', id, 'amount_kobo', amount_kobo, 'status', status) from public.space_payouts where space_id = p_space and status in ('prepared', 'approved', 'sending')));
end;
$$;

create function public.prepare_payout(p_space uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_total bigint;
begin
  if not private.is_platform_staff('{approver,preparer}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not private.payouts_on() then raise exception 'payouts_off' using errcode = 'P0001'; end if;
  if (select slug from public.spaces where id = p_space) is not distinct from 'wmt' then raise exception 'own_space' using errcode = 'P0001'; end if;
  if private.owns_space(p_space, private.current_user_id()) then raise exception 'own_payout' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.space_payout_accounts where space_id = p_space) then raise exception 'no_account' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('mt03_payout:' || p_space::text, 0));
  if exists (select 1 from public.space_payouts where space_id = p_space and status in ('prepared', 'approved', 'sending')) then
    raise exception 'payout_open' using errcode = 'P0001';
  end if;
  -- One statement, so the amount is the sum of the very rows recorded with it.
  with owed as materialized (
    select * from private.payout_owed(p_space, private.rules_now())
  ), payout as (
    insert into public.space_payouts (space_id, amount_kobo, prepared_by)
    select p_space, sum(amount_kobo), private.current_user_id() from owed having coalesce(sum(amount_kobo), 0) > 0
    returning id, amount_kobo
  ), items as (
    insert into public.space_payout_items (payout_id, space_id, payment_id, amount_kobo)
    select payout.id, p_space, owed.payment_id, owed.amount_kobo from payout, owed
  )
  select id, amount_kobo into v_id, v_total from payout;
  if v_id is null then raise exception 'nothing_owed' using errcode = 'P0001'; end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'payout.prepared', 'space_payouts', v_id, jsonb_build_object('amount_kobo', v_total));
  return v_id;
end;
$$;

create function public.decide_payout(p_payout uuid, p_approve boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  o public.space_payouts;
begin
  -- Cancelling only puts the money back to owed, so whoever prepares can do that too.
  if not private.is_platform_staff(case when p_approve is false then '{approver,preparer}'::text[] else '{approver}'::text[] end) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_approve and not private.payouts_on() then raise exception 'payouts_off' using errcode = 'P0001'; end if;
  select * into o from public.space_payouts where id = p_payout for update;
  if o.id is null then raise exception 'payout_not_found' using errcode = 'P0001'; end if;
  if p_approve then
    if o.status <> 'prepared' then raise exception 'payout_not_prepared' using errcode = 'P0001'; end if;
    if o.prepared_by = v_user then raise exception 'needs_second_person' using errcode = 'P0001'; end if;
    if private.owns_space(o.space_id, v_user) then raise exception 'own_payout' using errcode = 'P0001'; end if;
    -- A refund since it was prepared would make it too much.
    if exists (select 1 from private.payout_owed(o.space_id, private.rules_now()) where amount_kobo < 0) then raise exception 'payout_changed' using errcode = 'P0001'; end if;
    update public.space_payouts set status = 'approved', approved_by = v_user, approved_at = now() where id = p_payout;
  else
    if o.status not in ('prepared', 'approved') then raise exception 'payout_already_sent' using errcode = 'P0001'; end if;
    update public.space_payouts set status = 'cancelled', finished_at = now(), detail = left(nullif(btrim(p_note), ''), 300) where id = p_payout;
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (o.space_id, v_user, case when p_approve then 'payout.approved' else 'payout.cancelled' end, 'space_payouts', p_payout,
          jsonb_build_object('amount_kobo', o.amount_kobo, 'note', nullif(btrim(p_note), '')));
end;
$$;

-- The Worker's side (service role only). It has checked the caller's token and second step, and passes who they are.
-- Asked before Paystack is: nobody but the Space's owner, with payouts on and none under way, can have a bank account
-- looked up or registered.
create function public.check_payout_account(p_space uuid, p_actor uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.payouts_on() then raise exception 'payouts_off' using errcode = 'P0001'; end if;
  if not private.owns_space(p_space, p_actor) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.space_payouts where space_id = p_space and status in ('prepared', 'approved', 'sending')) then
    raise exception 'payout_open' using errcode = 'P0001';
  end if;
end;
$$;

-- Saves it, and checks again under the lock: something may have changed while Paystack was asked.
create function public.save_payout_account(p_space uuid, p_actor uuid, p_bank_name text, p_account_name text, p_last4 text, p_recipient text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := private.rules_now() + interval '24 hours';
  v_old text;
begin
  perform pg_advisory_xact_lock(hashtextextended('mt03_payout:' || p_space::text, 0));
  perform public.check_payout_account(p_space, p_actor);
  select account_last4 into v_old from public.space_payout_accounts where space_id = p_space;
  insert into public.space_payout_accounts (space_id, bank_name, account_name, account_last4, recipient_code, usable_from, updated_by)
  values (p_space, btrim(p_bank_name), btrim(p_account_name), p_last4, p_recipient, v_from, p_actor)
  on conflict (space_id) do update set bank_name = excluded.bank_name, account_name = excluded.account_name, account_last4 = excluded.account_last4,
    recipient_code = excluded.recipient_code, usable_from = excluded.usable_from, updated_by = excluded.updated_by, updated_at = now();
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_actor, 'payout_account.saved', 'space_payout_accounts', p_space, jsonb_build_object('from_last4', v_old, 'last4', p_last4, 'bank', btrim(p_bank_name), 'usable_from', v_from));
  return v_from;
end;
$$;

-- Marks it as being sent, before Paystack is asked. Asked again for one already being sent, it says so: the Worker
-- then looks the transfer up by its reference and never starts a second.
create function public.claim_payout(p_payout uuid, p_actor uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.space_payouts;
  a public.space_payout_accounts;
  v_again boolean := false;
begin
  if not private.staff_is(p_actor, '{approver}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into o from public.space_payouts where id = p_payout for update;
  if o.id is null then raise exception 'payout_not_found' using errcode = 'P0001'; end if;
  if o.status = 'sending' then
    v_again := true;
  else
    if not private.payouts_on() then raise exception 'payouts_off' using errcode = 'P0001'; end if;
    if o.status <> 'approved' then raise exception 'payout_not_approved' using errcode = 'P0001'; end if;
    if exists (select 1 from private.payout_owed(o.space_id, private.rules_now()) where amount_kobo < 0) then raise exception 'payout_changed' using errcode = 'P0001'; end if;
    select * into a from public.space_payout_accounts where space_id = o.space_id;
    if a.space_id is null then raise exception 'no_account' using errcode = 'P0001'; end if;
    if a.usable_from > private.rules_now() then raise exception 'account_too_new' using errcode = 'P0001'; end if;
    update public.space_payouts set status = 'sending', sent_at = now(), recipient_code = a.recipient_code, account_last4 = a.account_last4
     where id = p_payout returning * into o;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (o.space_id, p_actor, 'payout.sending', 'space_payouts', p_payout, jsonb_build_object('amount_kobo', o.amount_kobo, 'last4', o.account_last4));
  end if;
  return jsonb_build_object('reference', o.reference, 'amount_kobo', o.amount_kobo, 'currency', o.currency, 'recipient', o.recipient_code, 'again', v_again);
end;
$$;

-- What Paystack says happened to a transfer: from the Worker's own lookup, never from a webhook's body alone.
create function public.record_payout_result(p_reference text, p_status text, p_amount_kobo bigint, p_transfer_code text, p_detail text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  o public.space_payouts;
  v_to text := case p_status when 'success' then 'paid' when 'failed' then 'failed' when 'reversed' then 'reversed' end;
begin
  select * into o from public.space_payouts where reference = p_reference for update;
  if o.id is null then return 'unknown'; end if;
  if v_to is null then return 'waiting'; end if;                                    -- pending, otp and the like
  if p_amount_kobo is distinct from o.amount_kobo then return 'amount_mismatch'; end if;
  if o.status = v_to then return 'already'; end if;
  -- Sent, then paid, failed or reversed; and paid can still be reversed. Anything else is written down, not acted on:
  -- a late "success" for one that failed could pay for what a newer payout already covers.
  if not (o.status = 'sending' or (o.status = 'paid' and v_to = 'reversed')) then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (o.space_id, null, 'payout.unexpected', 'space_payouts', o.id, jsonb_build_object('status', o.status, 'paystack', p_status));
    return 'unexpected';
  end if;
  update public.space_payouts set status = v_to, finished_at = now(), transfer_code = coalesce(p_transfer_code, transfer_code), detail = left(p_detail, 300) where id = o.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (o.space_id, null, 'payout.' || v_to, 'space_payouts', o.id, jsonb_build_object('amount_kobo', o.amount_kobo, 'detail', left(p_detail, 300)));
  return 'applied';
end;
$$;

revoke execute on function private.payouts_on(), private.payout_owed(uuid, timestamptz), private.owns_space(uuid, uuid), private.staff_is(uuid, text[]),
  private.platform_staff_log(), private.platform_staff_fixed() from public, anon, authenticated;
revoke execute on function private.is_platform_staff(text[]) from public, anon;
grant execute on function private.is_platform_staff(text[]) to authenticated;
revoke execute on function public.payout_balance(uuid), public.prepare_payout(uuid), public.decide_payout(uuid, boolean, text),
  public.check_payout_account(uuid, uuid), public.save_payout_account(uuid, uuid, text, text, text, text), public.claim_payout(uuid, uuid), public.record_payout_result(text, text, bigint, text, text) from public, anon, authenticated;
grant execute on function public.payout_balance(uuid), public.prepare_payout(uuid), public.decide_payout(uuid, boolean, text) to authenticated;
grant execute on function public.check_payout_account(uuid, uuid), public.save_payout_account(uuid, uuid, text, text, text, text), public.claim_payout(uuid, uuid), public.record_payout_result(text, text, bigint, text, text) to service_role;
