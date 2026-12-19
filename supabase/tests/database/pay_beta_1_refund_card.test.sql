-- PAY-BETA-1 (Reviewer, 19 Dec): a full refund or chargeback takes the card off renewals, for every plan length.
-- Before this, only a 3, 6 or 12-month payment dropped the card (PLANS-01), so a monthly payment refunded in full went
-- past due with next_charge_at = now and claim_renewals charged the same card N5,000 again within a minute.
-- A partial refund changes nothing. Synthetic data; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(14);

select set_config('wmt.test_now', now()::text, true) is null;
insert into auth.users (id, email) values
  ('92b00000-0000-4000-8000-0000000000a1', 'paybeta-a@example.test'),
  ('92b00000-0000-4000-8000-0000000000b1', 'paybeta-b@example.test'),
  ('92b00000-0000-4000-8000-0000000000c1', 'paybeta-c@example.test');
update public.profiles set time_zone = 'UTC' where id::text like '92b00000-%';
insert into public.spaces (id, slug, name) values ('92b00000-0000-4000-8000-000000000001', 'pay-beta-1', 'PAY-BETA-1, disposable');
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days)
values ('92b00000-0000-4000-8000-000000000002', '92b00000-0000-4000-8000-000000000001', 'Monthly', 500000, 10);

create function pg_temp.paid(p_ref text, p_amount bigint, p_at timestamptz) returns text language sql as $$
  select public.apply_payment_success(p_ref, jsonb_build_object('status', 'success', 'amount', p_amount, 'currency', 'NGN',
    'id', (extract(epoch from clock_timestamp()) * 1000000)::bigint % 1000000000, 'paid_at', p_at::text, 'channel', 'card')) $$;
-- A member on the monthly plan with a saved card whose month ends in an hour.
create function pg_temp.member(p_letter text) returns void language plpgsql as $$
declare
  u uuid := ('92b00000-0000-4000-8000-0000000000' || p_letter || '1')::uuid;
begin
  insert into public.memberships (space_id, user_id, role) values ('92b00000-0000-4000-8000-000000000001', u, 'member');
  insert into public.billing_customers (id, space_id, user_id, email)
  values (('92b00000-0000-4000-8000-0000000000' || p_letter || '2')::uuid, '92b00000-0000-4000-8000-000000000001', u,
          'paybeta-' || p_letter || '@example.test');
  insert into public.payment_methods (id, space_id, customer_id, authorization_code, channel, reusable, is_default)
  values (('92b00000-0000-4000-8000-0000000000' || p_letter || '3')::uuid, '92b00000-0000-4000-8000-000000000001',
          ('92b00000-0000-4000-8000-0000000000' || p_letter || '2')::uuid, 'AUTH_paybeta_' || p_letter, 'card', true, true);
  insert into public.subscriptions (space_id, user_id, plan_id, status, payment_method_id, current_period_start, current_period_end, next_charge_at)
  values ('92b00000-0000-4000-8000-000000000001', u, '92b00000-0000-4000-8000-000000000002', 'active',
          ('92b00000-0000-4000-8000-0000000000' || p_letter || '3')::uuid, now() - interval '1 month' + interval '1 hour',
          now() + interval '1 hour', now() + interval '1 hour');
end $$;
create temp table pb_t (k text primary key, v jsonb);
select pg_temp.member('a');
select pg_temp.member('b');
select pg_temp.member('c');

-- Each is charged N5,000 by card for her next month, and it's paid.
select set_config('wmt.test_now', (now() + interval '2 hours')::text, true) is null;
insert into pb_t select substr(r.email, 9, 1), to_jsonb(r) from public.claim_renewals(50) r where r.email like 'paybeta-%';
select is((select count(*)::int from pb_t), 3, 'PAY-BETA-1: the three monthly renewals are charged by card');
select is((select string_agg(pg_temp.paid(v ->> 'reference', 500000, now() + interval '2 hours'), ',' order by k) from pb_t),
  'applied,applied,applied', 'PAY-BETA-1: and paid');

-- A: a full refund (Muheez's undo after the first real payment).
select is(public.apply_payment_reversal((select v ->> 'reference' from pb_t where k = 'a'), 'refund', 500000), 'applied',
  'PAY-BETA-1: A''s N5,000 is refunded in full');
select is((select coalesce(payment_method_id::text, 'no card') from public.subscriptions where user_id = '92b00000-0000-4000-8000-0000000000a1'),
  'no card', 'PAY-BETA-1: a full refund of a monthly payment takes her card off renewals');
select is((select plan_id from public.subscriptions where user_id = '92b00000-0000-4000-8000-0000000000a1'),
  '92b00000-0000-4000-8000-000000000002'::uuid, 'PAY-BETA-1: she stays on the monthly plan');
select is((select status::text from public.subscriptions where user_id = '92b00000-0000-4000-8000-0000000000a1'), 'past_due',
  'PAY-BETA-1: she is past due with the usual grace, so she can pay again herself');
select is((select count(*)::int from public.payment_methods where id = '92b00000-0000-4000-8000-0000000000a3'), 1,
  'PAY-BETA-1: the card itself is kept (she can choose to use it again at checkout)');
select is((select count(*)::int from public.audit_log where action = 'subscription.card_removed'
            and target_id = (select id from public.subscriptions where user_id = '92b00000-0000-4000-8000-0000000000a1')
            and details ->> 'kind' = 'refund'), 1, 'PAY-BETA-1: the audit log says why the card was taken off');

-- B: a chargeback.
select is(public.apply_payment_reversal((select v ->> 'reference' from pb_t where k = 'b'), 'chargeback', 500000), 'applied',
  'PAY-BETA-1: B charges back her N5,000');
select is((select coalesce(payment_method_id::text, 'no card') from public.subscriptions where user_id = '92b00000-0000-4000-8000-0000000000b1'),
  'no card', 'PAY-BETA-1: a chargeback of a monthly payment takes her card off renewals too');

-- C: a partial refund keeps everything as it was.
select is(public.apply_payment_reversal((select v ->> 'reference' from pb_t where k = 'c'), 'refund', 100000), 'applied',
  'PAY-BETA-1: C gets N1,000 back');
select is((select payment_method_id::text || '/' || status::text from public.subscriptions where user_id = '92b00000-0000-4000-8000-0000000000c1'),
  '92b00000-0000-4000-8000-0000000000c3/active', 'PAY-BETA-1: a partial refund keeps her card and her month');

-- A minute later, no renewal charges A's or B's card again.
select set_config('wmt.test_now', (now() + interval '2 hours 1 minute')::text, true) is null;
select is((select count(*)::int from public.claim_renewals(50) r where r.email in ('paybeta-a@example.test', 'paybeta-b@example.test')
            and r.authorization_code is not null), 0, 'PAY-BETA-1: no card renewal is taken after a full refund or chargeback');
select is((select count(*)::int from public.payments p join public.subscriptions s on s.user_id = p.user_id and s.space_id = p.space_id
            where p.user_id in ('92b00000-0000-4000-8000-0000000000a1', '92b00000-0000-4000-8000-0000000000b1') and p.status = 'pending'
              and p.created_at > (select min(created_at) from public.refunds where space_id = '92b00000-0000-4000-8000-000000000001')), 0,
  'PAY-BETA-1: and no new charge is started for either');

select * from finish();
rollback;
