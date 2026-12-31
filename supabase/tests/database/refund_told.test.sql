-- REFUND-TOLD: a refund is told once, and nobody is asked to pay straight after a full one. Synthetic data; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(23);
-- The restore test runs this on a copy of a live group too: other people's renewals mustn't be claimed first. Rolls back.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;

select set_config('wmt.test_now', now()::text, true) is null;
insert into auth.users (id, email) values
  ('92e00000-0000-4000-8000-0000000000a1', 'refundtold-a@example.test'),
  ('92e00000-0000-4000-8000-0000000000b1', 'refundtold-b@example.test'),
  ('92e00000-0000-4000-8000-0000000000c1', 'refundtold-c@example.test');
update public.profiles set time_zone = 'UTC' where id::text like '92e00000-%';
insert into public.spaces (id, slug, name) values ('92e00000-0000-4000-8000-000000000001', 'refund-told', 'REFUND-TOLD, disposable');
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days)
values ('92e00000-0000-4000-8000-000000000002', '92e00000-0000-4000-8000-000000000001', 'Monthly', 500000, 10);

create function pg_temp.paid(p_ref text, p_amount bigint, p_at timestamptz) returns text language sql as $$
  select public.apply_payment_success(p_ref, jsonb_build_object('status', 'success', 'amount', p_amount, 'currency', 'NGN',
    'id', (extract(epoch from clock_timestamp()) * 1000000)::bigint % 1000000000, 'paid_at', p_at::text, 'channel', 'card')) $$;
-- A member on the monthly plan with a saved card whose month ends in an hour.
create function pg_temp.member(p_letter text) returns void language plpgsql as $$
declare
  u uuid := ('92e00000-0000-4000-8000-0000000000' || p_letter || '1')::uuid;
begin
  insert into public.memberships (space_id, user_id, role) values ('92e00000-0000-4000-8000-000000000001', u, 'member');
  insert into public.billing_customers (id, space_id, user_id, email)
  values (('92e00000-0000-4000-8000-0000000000' || p_letter || '2')::uuid, '92e00000-0000-4000-8000-000000000001', u,
          'refundtold-' || p_letter || '@example.test');
  insert into public.payment_methods (id, space_id, customer_id, authorization_code, channel, reusable, is_default)
  values (('92e00000-0000-4000-8000-0000000000' || p_letter || '3')::uuid, '92e00000-0000-4000-8000-000000000001',
          ('92e00000-0000-4000-8000-0000000000' || p_letter || '2')::uuid, 'AUTH_refundtold_' || p_letter, 'card', true, true);
  insert into public.subscriptions (space_id, user_id, plan_id, status, payment_method_id, current_period_start, current_period_end, next_charge_at)
  values ('92e00000-0000-4000-8000-000000000001', u, '92e00000-0000-4000-8000-000000000002', 'active',
          ('92e00000-0000-4000-8000-0000000000' || p_letter || '3')::uuid, now() - interval '1 month' + interval '1 hour',
          now() + interval '1 hour', now() + interval '1 hour');
end $$;
create temp table pb_t (k text primary key, v jsonb);
select pg_temp.member('a');
select pg_temp.member('b');
select pg_temp.member('c');

-- Each is charged N5,000 by card for her next month, and it's paid.
select set_config('wmt.test_now', (now() + interval '2 hours')::text, true) is null;
insert into pb_t select substr(r.email, 12, 1), to_jsonb(r) from public.claim_renewals(50) r where r.email like 'refundtold-%';
select is((select count(*)::int from pb_t), 3, 'REFUND-TOLD: the three monthly renewals are charged by card');
select is((select string_agg(pg_temp.paid(v ->> 'reference', 500000, now() + interval '2 hours'), ',' order by k) from pb_t),
  'applied,applied,applied', 'REFUND-TOLD: and paid');

-- A is refunded in full, B charges it back, C gets N1,000 back.
create function pg_temp.sub(p text) returns public.subscriptions language sql as $$ select * from public.subscriptions where user_id = ('92e00000-0000-4000-8000-0000000000' || p || '1')::uuid $$;
create function pg_temp.told(p text) returns text language sql as $$
  select coalesce(string_agg(title || ' / ' || body, ' ; ' order by title), 'nothing') from public.notifications where user_id = ('92e00000-0000-4000-8000-0000000000' || p || '1')::uuid $$;
select is(public.apply_payment_reversal((select v ->> 'reference' from pb_t where k = 'a'), 'refund', 500000, 7001), 'applied', 'A is refunded in full');
select is(public.apply_payment_reversal((select v ->> 'reference' from pb_t where k = 'b'), 'chargeback', 500000), 'applied', 'B charges theirs back');
select is(public.apply_payment_reversal((select v ->> 'reference' from pb_t where k = 'c'), 'refund', 100000, 7002), 'applied', 'C gets a part back');
select is(public.apply_payment_reversal((select v ->> 'reference' from pb_t where k = 'a'), 'refund', 500000, 7001), 'already', 'the same refund told to us again');
select is(pg_temp.told('a'), 'Your refund is on its way / ₦5,000 has been sent back. It can take 3 to 10 working days.', 'A is told once, with the amount');
select is(pg_temp.told('b'), 'nothing', 'a chargeback is the bank''s news, not ours');
select is(pg_temp.told('c'), 'Your refund is on its way / ₦1,000 has been sent back. It can take 3 to 10 working days.', 'C is told the part');
select is((pg_temp.sub('a')).refunded_kobo, 500000::bigint, 'A''s membership knows it is unpaid because of the refund');
select is((pg_temp.sub('b')).refunded_kobo, null, 'B''s does not');
select is((pg_temp.sub('c')).refunded_kobo || (pg_temp.sub('c')).status::text, null, 'nor C''s, whose month stands');

-- A minute later, and on the retries: B is asked to pay as before, A is not.
select set_config('wmt.test_now', (now() + interval '2 hours 1 minute')::text, true) is null;
select is((select count(*)::int from public.claim_renewals(50) r where r.email like 'refundtold-%'), 0, 'no card is charged');
select ok(pg_temp.told('b') like 'Your membership is due today / ₦5,000 keeps the platform%', 'B is told it is due');
select set_config('wmt.test_now', (now() + interval '1 day 3 hours')::text, true) is null;
select is((select count(*)::int from public.claim_renewals(50) r where r.email like 'refundtold-%'), 0, 'nor the next day');
select ok(pg_temp.told('a') not like '%due%', 'A is not asked to pay');
select is((pg_temp.sub('a')).grace_ends_at, private.fee_deadline((pg_temp.sub('a')).space_id, (pg_temp.sub('a')).user_id, now() + interval '2 hours'),
  'and still has to 11pm on the 5th day (FEE-DEADLINE)');
select is((pg_temp.sub('a')).refunded_kobo, 500000::bigint, 'the retries do not lose it');
select set_config('wmt.test_now', (date_trunc('day', now()) + interval '5 days 12 hours')::text, true) is null;
update public.subscriptions set grace_ends_at = private.rules_now() + interval '3 hours' where space_id = '92e00000-0000-4000-8000-000000000001' and status = 'past_due';
select ok(private.trial_payments() is not null, 'the last day');
select ok(pg_temp.told('b') like '%Last day to pay%', 'B hears it is the last day');
select ok(pg_temp.told('a') not like '%Last day%', 'A does not');

-- A pays again: an ordinary membership, with its ordinary reminders.
update public.subscriptions set status = 'active', current_period_end = private.rules_now() + interval '1 month', next_charge_at = private.rules_now() + interval '1 month', grace_ends_at = null, failed_attempts = 0
 where id = (pg_temp.sub('a')).id;
select is((pg_temp.sub('a')).refunded_kobo, null, 'paid again, so it is forgotten');
select set_config('wmt.test_now', (private.rules_now() + interval '1 month 1 minute')::text, true) is null;
select ok((select count(*) from public.claim_renewals(50)) >= 0 and pg_temp.told('a') like '%Your membership is due%', 'and next month they are told it is due');

select * from finish();
rollback;
