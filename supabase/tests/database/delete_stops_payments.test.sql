-- DELETE-STOPS-PAYMENTS: asking for the account to be deleted stops the payments at once, not when the nightly job
-- gets to it (on production there is no such job yet). u1 pays by card and asks; u2 is in the trial and asks; u3 pays
-- by card and doesn't ask. Own rows only (F-09).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(16);
-- The restore test runs this on a copy of a live group too: other people's renewals mustn't be claimed first. Rolls back.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;

insert into auth.users (id, email) values
  ('fd000000-0000-4000-8000-0000000000e1', 'dsp-u1@example.test'),
  ('fd000000-0000-4000-8000-0000000000e2', 'dsp-u2@example.test'),
  ('fd000000-0000-4000-8000-0000000000e3', 'dsp-u3@example.test');
insert into public.spaces (id, slug, name) values ('fd000000-0000-4000-8000-0000000000a1', 'dsp', 'Delete');
insert into public.space_settings (space_id) values ('fd000000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id)
select 'fd000000-0000-4000-8000-0000000000a1', u
  from unnest(array['fd000000-0000-4000-8000-0000000000e1', 'fd000000-0000-4000-8000-0000000000e2', 'fd000000-0000-4000-8000-0000000000e3']::uuid[]) u;
insert into public.member_plans (id, space_id, name, amount_kobo) values
  ('fd000000-0000-4000-8000-0000000000b1', 'fd000000-0000-4000-8000-0000000000a1', 'Monthly', 500000);
insert into public.billing_customers (id, space_id, user_id, email) values
  ('fd000000-0000-4000-8000-0000000000c1', 'fd000000-0000-4000-8000-0000000000a1', 'fd000000-0000-4000-8000-0000000000e1', 'dsp-u1@example.test'),
  ('fd000000-0000-4000-8000-0000000000c3', 'fd000000-0000-4000-8000-0000000000a1', 'fd000000-0000-4000-8000-0000000000e3', 'dsp-u3@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, reusable, is_default, last4) values
  ('fd000000-0000-4000-8000-0000000000d1', 'fd000000-0000-4000-8000-0000000000a1', 'fd000000-0000-4000-8000-0000000000c1', 'AUTH_dsp1', true, true, '4081'),
  ('fd000000-0000-4000-8000-0000000000d3', 'fd000000-0000-4000-8000-0000000000a1', 'fd000000-0000-4000-8000-0000000000c3', 'AUTH_dsp3', true, true, '4083');
insert into public.subscriptions (id, space_id, user_id, plan_id, payment_method_id, status, trial_ends_at, current_period_start, current_period_end, next_charge_at) values
  ('fd000000-0000-4000-8000-0000000000f1', 'fd000000-0000-4000-8000-0000000000a1', 'fd000000-0000-4000-8000-0000000000e1', 'fd000000-0000-4000-8000-0000000000b1',
   'fd000000-0000-4000-8000-0000000000d1', 'active', null, '2027-02-10 10:00+00', '2027-03-10 10:00+00', '2027-03-10 10:00+00'),
  ('fd000000-0000-4000-8000-0000000000f2', 'fd000000-0000-4000-8000-0000000000a1', 'fd000000-0000-4000-8000-0000000000e2', 'fd000000-0000-4000-8000-0000000000b1',
   null, 'trialing', '2027-03-08 22:59+00', null, null, null),
  ('fd000000-0000-4000-8000-0000000000f3', 'fd000000-0000-4000-8000-0000000000a1', 'fd000000-0000-4000-8000-0000000000e3', 'fd000000-0000-4000-8000-0000000000b1',
   'fd000000-0000-4000-8000-0000000000d3', 'active', null, '2027-02-10 10:00+00', '2027-03-10 10:00+00', '2027-03-10 10:00+00');

create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.ask(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform public.request_account_deletion();
  perform set_config('request.jwt.claims', '', true);
end $$;

select pg_temp.at('2027-03-01 09:00+00');
select pg_temp.ask('fd000000-0000-4000-8000-0000000000e1');
select pg_temp.ask('fd000000-0000-4000-8000-0000000000e2');
select isnt((select deletion_requested_at from public.profiles where id = 'fd000000-0000-4000-8000-0000000000e1'), null, 'the request is kept');
select results_eq($$ select status::text, next_charge_at from public.subscriptions where id = 'fd000000-0000-4000-8000-0000000000f1' $$,
  $$ values ('ended', null::timestamptz) $$, 'the membership ends at once, with no next charge');
select is((select status::text from public.subscriptions where id = 'fd000000-0000-4000-8000-0000000000f2'), 'ended', 'a free trial too');
select isnt((select disabled_at from public.payment_methods where id = 'fd000000-0000-4000-8000-0000000000d1'), null, 'the saved card is switched off');
select is((select count(*)::int from public.membership_exits where user_id = 'fd000000-0000-4000-8000-0000000000e1'), 0, 'no early-exit charge is made up');

-- No reminder the day before, no "trial ends", and no charge on the day.
select pg_temp.at('2027-03-09 09:00+00');
select private.renewal_reminders();
select private.trial_payments();
select is((select count(*)::int from public.notifications where user_id in ('fd000000-0000-4000-8000-0000000000e1', 'fd000000-0000-4000-8000-0000000000e2')
            and (dedupe_key like 'renewal-reminder:%' or dedupe_key like 'trial-%')), 0, 'nobody who asked is reminded to pay');
select pg_temp.at('2027-03-10 10:30+00');
create temp table claimed as select subscription_id from public.claim_renewals(50);
select is((select count(*)::int from claimed where subscription_id = 'fd000000-0000-4000-8000-0000000000f1'), 0, 'the card of someone who asked to be deleted is not charged');
select is((select count(*)::int from claimed where subscription_id = 'fd000000-0000-4000-8000-0000000000f3'), 1, 'everyone else renews as before');

-- A payment they had already opened, landing after they asked: kept, flagged, and never a new membership.
insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status, created_at, plan_id)
values ('fd000000-0000-4000-8000-0000000000a1', 'fd000000-0000-4000-8000-0000000000e1', 'wmt_dsplate', 500000, 'NGN', 'membership', 'pending',
        '2027-03-01 08:55+00', 'fd000000-0000-4000-8000-0000000000b1');
select public.apply_payment_success('wmt_dsplate', jsonb_build_object('id', 987654321, 'status', 'success', 'amount', 500000, 'currency', 'NGN',
  'paid_at', '2027-03-01T09:01:00Z', 'channel', 'card'));
select is((select count(*)::int from public.subscriptions where user_id = 'fd000000-0000-4000-8000-0000000000e1' and status <> 'ended'), 0,
  'a payment already on its way starts no new membership');
select is((select count(*)::int from public.audit_log l join public.payments p on p.id = l.target_id
            where p.reference = 'wmt_dsplate' and l.action = 'payment.after_cancel'), 1, 'and is flagged for a refund by hand');

-- The same with the card in it, as Paystack sends it: the saved one, then one they hadn't used before. Both stay off.
create function pg_temp.late(p_ref text, p_id bigint, p_code text) returns void language plpgsql as $$
begin
  insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status, created_at, plan_id)
  values ('fd000000-0000-4000-8000-0000000000a1', 'fd000000-0000-4000-8000-0000000000e1', p_ref, 500000, 'NGN', 'membership', 'pending',
          '2027-03-01 08:56+00', 'fd000000-0000-4000-8000-0000000000b1');
  perform public.apply_payment_success(p_ref, jsonb_build_object('id', p_id, 'status', 'success', 'amount', 500000, 'currency', 'NGN',
    'paid_at', '2027-03-01T09:02:00Z', 'channel', 'card', 'customer', jsonb_build_object('email', 'dsp-u1@example.test', 'customer_code', 'CUS_dsp1'),
    'authorization', jsonb_build_object('authorization_code', p_code, 'signature', 'SIG_' || p_code, 'channel', 'card', 'last4', '4081', 'reusable', true)));
end $$;
select pg_temp.late('wmt_dsplate2', 987654322, 'AUTH_dsp1');
select isnt((select disabled_at from public.payment_methods where id = 'fd000000-0000-4000-8000-0000000000d1'), null, 'a late payment with the saved card leaves it off');
select pg_temp.late('wmt_dsplate3', 987654323, 'AUTH_dsp1new');
select is((select count(*)::int from public.payment_methods where authorization_code = 'AUTH_dsp1new'), 1, 'a late payment with another card keeps its record');
select is((select count(*)::int from public.payment_methods m join public.billing_customers c on c.id = m.customer_id
            where c.user_id = 'fd000000-0000-4000-8000-0000000000e1' and m.disabled_at is null), 0, 'and that one is off too');

-- Asking twice is one request, and only their own membership is touched.
select lives_ok($$ select pg_temp.ask('fd000000-0000-4000-8000-0000000000e1') $$, 'asking twice is fine');
select is((select count(*)::int from public.audit_log where actor_id = 'fd000000-0000-4000-8000-0000000000e1' and action = 'subscription.stopped_by_deletion'), 1, 'recorded once');
select is((select disabled_at from public.payment_methods where id = 'fd000000-0000-4000-8000-0000000000d3'), null, 'nobody else''s card is touched');

select * from finish();
rollback;
