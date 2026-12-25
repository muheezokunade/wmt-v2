-- One person, two groups (SPACES-EXIT; Claude 6's finds 3 and 5, 23 Dec). Paystack knows a person by their email, so the
-- same customer and the same card come back from both groups. And a payment that lands after they left starts nothing.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(11);

select set_config('wmt.test_now', now()::text, true) is null;
insert into auth.users (id, email) values ('2a000000-0000-4000-8000-0000000000a1', 'two-groups@example.test'), ('2a000000-0000-4000-8000-0000000000b1', 'left-early@example.test');
insert into public.spaces (id, slug, name) values ('2a000000-0000-4000-8000-000000000001', 'two-groups-a', 'Group A'), ('2a000000-0000-4000-8000-000000000002', 'two-groups-b', 'Group B');
insert into public.memberships (space_id, user_id, role) select s, u, 'member'
  from unnest(array['2a000000-0000-4000-8000-000000000001', '2a000000-0000-4000-8000-000000000002']::uuid[]) s,
       unnest(array['2a000000-0000-4000-8000-0000000000a1', '2a000000-0000-4000-8000-0000000000b1']::uuid[]) u;
insert into public.member_plans (space_id, name, amount_kobo) values ('2a000000-0000-4000-8000-000000000001', 'Monthly', 500000), ('2a000000-0000-4000-8000-000000000002', 'Monthly', 300000);

create function pg_temp.start(s uuid, u uuid) returns text language sql as $$
  select public.begin_membership_payment(s, u, 'two-groups@example.test') ->> 'reference' $$;
create function pg_temp.paid(ref text, n int) returns text language sql as $$
  select public.apply_payment_success(ref, jsonb_build_object('status', 'success', 'amount', (select amount_kobo from public.payments where reference = ref), 'currency', 'NGN',
    'id', n, 'paid_at', now()::text, 'channel', 'card', 'customer', jsonb_build_object('customer_code', 'CUS_' || (select user_id from public.payments where reference = ref), 'email', 'two-groups@example.test'),
    'authorization', jsonb_build_object('authorization_code', 'AUTH_' || (select user_id from public.payments where reference = ref), 'reusable', true, 'last4', '4081', 'brand', 'visa', 'exp_month', '12', 'exp_year', '2030'))) $$;
create function pg_temp.card_of(s uuid) returns uuid language sql as $$
  select m.space_id from public.subscriptions x join public.payment_methods m on m.id = x.payment_method_id
   where x.space_id = s and x.user_id = '2a000000-0000-4000-8000-0000000000a1' $$;

select is(pg_temp.paid(pg_temp.start('2a000000-0000-4000-8000-000000000001', '2a000000-0000-4000-8000-0000000000a1'), 21), 'applied', 'they pay in the first group');
select lives_ok($$ select pg_temp.paid(pg_temp.start('2a000000-0000-4000-8000-000000000002', '2a000000-0000-4000-8000-0000000000a1'), 22) $$, 'and in the second, with the same card and email');
select is((select count(*)::int from public.subscriptions where user_id = '2a000000-0000-4000-8000-0000000000a1' and status = 'active' and current_period_end > now()), 2, 'both groups give them a month');
select is(pg_temp.card_of('2a000000-0000-4000-8000-000000000001'), '2a000000-0000-4000-8000-000000000001'::uuid, 'the first group renews from its own saved card');
select is(pg_temp.card_of('2a000000-0000-4000-8000-000000000002'), '2a000000-0000-4000-8000-000000000002'::uuid, 'the second from its own');
select is((select count(*)::int from public.payment_methods m join public.billing_customers c on c.id = m.customer_id
            where c.user_id = '2a000000-0000-4000-8000-0000000000a1' and m.is_default), 2, 'each group has one card in use');
-- Paying again in the first group keeps one row for the card, not two.
update public.subscriptions set current_period_end = now() + interval '2 days' where space_id = '2a000000-0000-4000-8000-000000000001' and user_id = '2a000000-0000-4000-8000-0000000000a1';
update public.payments set created_at = now() - interval '1 month', paid_at = now() - interval '1 month', verified_at = now() - interval '1 month' where user_id = '2a000000-0000-4000-8000-0000000000a1' and status = 'success';
select is(pg_temp.paid(pg_temp.start('2a000000-0000-4000-8000-000000000001', '2a000000-0000-4000-8000-0000000000a1'), 23), 'applied', 'the next payment in the first group counts');
select is((select count(*)::int from public.payment_methods m join public.billing_customers c on c.id = m.customer_id where c.user_id = '2a000000-0000-4000-8000-0000000000a1'), 2, 'and the same card is still one row in each group');

-- A first payment left open, they leave, and then it clears.
create temp table late as select pg_temp.start('2a000000-0000-4000-8000-000000000002', '2a000000-0000-4000-8000-0000000000b1') as ref;
update public.memberships set status = 'left' where space_id = '2a000000-0000-4000-8000-000000000002' and user_id = '2a000000-0000-4000-8000-0000000000b1';
select is(pg_temp.paid((select ref from late), 24), 'applied', 'the money is recorded');
select is((select count(*)::int from public.subscriptions where user_id = '2a000000-0000-4000-8000-0000000000b1'), 0, 'no membership starts in a group they left');
select is((select count(*)::int from public.audit_log a join public.payments p on p.id = a.target_id where p.reference = (select ref from late) and a.action = 'payment.after_cancel'), 1, 'and admins see it to refund');
select * from finish();
rollback;
