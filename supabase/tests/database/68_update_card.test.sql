-- PAY-06 part 2 (Dec-54): Change card. A ₦50 card payment saves the new card; renewals then use it.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(5);

insert into auth.users (id, email) values
  ('f6800000-0000-4000-8000-0000000000e1', 'card-member@example.test'),
  ('f6800000-0000-4000-8000-0000000000e2', 'card-unpaid@example.test');
insert into public.spaces (id, slug, name) values ('f6800000-0000-4000-8000-0000000000a1', 'p68-card', 'Card');
insert into public.space_settings (space_id) values ('f6800000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id)
  select 'f6800000-0000-4000-8000-0000000000a1', u from unnest(array['f6800000-0000-4000-8000-0000000000e1', 'f6800000-0000-4000-8000-0000000000e2']::uuid[]) u;
insert into public.member_plans (id, space_id, name, amount_kobo) values ('f6800000-0000-4000-8000-0000000000b1', 'f6800000-0000-4000-8000-0000000000a1', 'Monthly', 500000);
insert into public.billing_customers (id, space_id, user_id, email) values
  ('f6800000-0000-4000-8000-0000000000c1', 'f6800000-0000-4000-8000-0000000000a1', 'f6800000-0000-4000-8000-0000000000e1', 'card-member@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, reusable, is_default, last4) values
  ('f6800000-0000-4000-8000-0000000000d1', 'f6800000-0000-4000-8000-0000000000a1', 'f6800000-0000-4000-8000-0000000000c1', 'AUTH_old_card', true, true, '1111');
insert into public.subscriptions (id, space_id, user_id, plan_id, payment_method_id, status, current_period_start, current_period_end, next_charge_at) values
  ('f6800000-0000-4000-8000-0000000000f1', 'f6800000-0000-4000-8000-0000000000a1', 'f6800000-0000-4000-8000-0000000000e1', 'f6800000-0000-4000-8000-0000000000b1',
   'f6800000-0000-4000-8000-0000000000d1', 'active', now() - interval '10 days', now() + interval '20 days', now() + interval '20 days');

create temp table started as select public.begin_card_update('f6800000-0000-4000-8000-0000000000a1', 'f6800000-0000-4000-8000-0000000000e1', 'card-member@example.test') as r;
select is((select (r ->> 'amount_kobo')::int from started), 5000, 'a card change is a ₦50 payment');
select throws_ok($$ select public.begin_card_update('f6800000-0000-4000-8000-0000000000a1', 'f6800000-0000-4000-8000-0000000000e2', 'card-unpaid@example.test') $$,
  'P0001', 'no_membership', 'only a member with a membership changes card');

select is(public.apply_payment_success((select r ->> 'reference' from started), jsonb_build_object(
  'status', 'success', 'amount', 5000, 'currency', 'NGN', 'channel', 'card', 'paid_at', now(),
  'authorization', jsonb_build_object('authorization_code', 'AUTH_new_card', 'reusable', true, 'brand', 'visa', 'last4', '4242'))), 'applied',
  'Paystack''s verified answer is applied');
select is((select m.last4 from public.subscriptions s join public.payment_methods m on m.id = s.payment_method_id
            where s.id = 'f6800000-0000-4000-8000-0000000000f1'), '4242', 'renewals now use the new card');
select results_eq($$ select status::text, current_period_end > now() + interval '19 days' from public.subscriptions where id = 'f6800000-0000-4000-8000-0000000000f1' $$,
  $$ values ('active'::text, true) $$, 'and nothing else about the membership changed');

select * from finish();
rollback;
