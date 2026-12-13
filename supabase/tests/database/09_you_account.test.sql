-- G-10: download my data (only my own rows) and delete my account (R2 first, then the account).
-- DEC-32: payment records stay 6 years without the person; DEC-33: Brother/Sister is set by admins.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(32);

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000aa11', 'you1@example.test'),
  ('00000000-0000-0000-0000-00000000aa12', 'you2@example.test'),
  ('00000000-0000-0000-0000-00000000aa13', 'you3@example.test'),
  ('00000000-0000-0000-0000-00000000aa14', 'you-admin@example.test');
insert into public.spaces (id, slug, name) values ('00000000-0000-0000-0000-00000000ab01', 'you-space', 'You');
insert into public.memberships (space_id, user_id) values
  ('00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa11'),
  ('00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa12'),
  ('00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa13');
insert into public.memberships (space_id, user_id, role) values
  ('00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa14', 'admin');
update public.profiles set first_name = 'Amina' where id = '00000000-0000-0000-0000-00000000aa11';
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds) values
  ('00000000-0000-0000-0000-00000000ac01', '00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa11', 'reflection_note', 'audio/webm', 1000, 10),
  ('00000000-0000-0000-0000-00000000ac02', '00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa12', 'reflection_note', 'audio/webm', 1000, 10);

-- DEC-32 fixtures: aa11's billing (customer with email, saved card, membership, invoice, payment,
-- refund, a raw webhook) and two old payments in the Space, one past 6 years and one not.
insert into public.billing_customers (id, space_id, user_id, email) values
  ('00000000-0000-0000-0000-00000000ad01', '00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa11', 'you1@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, card_brand, last4, reusable) values
  ('00000000-0000-0000-0000-00000000ad02', '00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000ad01',
   'AUTH_you_test', 'visa', '4081', true);
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values
  ('00000000-0000-0000-0000-00000000ad03', '00000000-0000-0000-0000-00000000ab01', 'You plan', 500000, 10);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, payment_method_id) values
  ('00000000-0000-0000-0000-00000000ad04', '00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa11',
   '00000000-0000-0000-0000-00000000ad03', 'active', '00000000-0000-0000-0000-00000000ad02');
insert into public.invoices (id, space_id, user_id, subscription_id, amount_kobo, status, paid_at) values
  ('00000000-0000-0000-0000-00000000ad05', '00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa11',
   '00000000-0000-0000-0000-00000000ad04', 500000, 'paid', now());
insert into public.payments (id, space_id, user_id, invoice_id, reference, amount_kobo, status, paid_at, verified_at, payment_method_id) values
  ('00000000-0000-0000-0000-00000000ad06', '00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa11',
   '00000000-0000-0000-0000-00000000ad05', 'you-test-0001', 500000, 'success', now(), now(), '00000000-0000-0000-0000-00000000ad02');
insert into public.refunds (id, space_id, payment_id, amount_kobo) values
  ('00000000-0000-0000-0000-00000000ad07', '00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000ad06', 1000);
insert into public.webhook_events (event, event_key, signature_ok, payload) values
  ('charge.success', 'charge.success:you-test-0001', true,
   '{"event": "charge.success", "data": {"reference": "you-test-0001", "amount": 500000, "status": "success",
     "customer": {"email": "you1@example.test", "first_name": "Amina"}, "authorization": {"last4": "4081"}}}');
insert into public.payments (id, space_id, user_id, reference, amount_kobo, created_at) values
  ('00000000-0000-0000-0000-00000000ad08', '00000000-0000-0000-0000-00000000ab01', null, 'you-test-old-7y', 100000, now() - interval '7 years'),
  ('00000000-0000-0000-0000-00000000ad09', '00000000-0000-0000-0000-00000000ab01', null, 'you-test-old-5y', 100000, now() - interval '5 years');
insert into public.refunds (space_id, payment_id, amount_kobo) values
  ('00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000ad08', 1000);

-- DEC-33 fixtures: aa12 and aa13 are sisters and buddies.
update public.profiles set gender = 'sister'
 where id in ('00000000-0000-0000-0000-00000000aa12', '00000000-0000-0000-0000-00000000aa13');
insert into public.buddy_families (id, space_id, name) values
  ('00000000-0000-0000-0000-00000000ae01', '00000000-0000-0000-0000-00000000ab01', 'You family');
insert into public.buddy_pairs (id, space_id, family_id, member_a, member_b, kind, started_on) values
  ('00000000-0000-0000-0000-00000000ae02', '00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000ae01',
   '00000000-0000-0000-0000-00000000aa12', '00000000-0000-0000-0000-00000000aa13', 'buddy', current_date - 10);

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- F-11: this file checks what the export holds, not how often it may run (f11_export_limit does),
-- so it lifts the 5-an-hour limit inside its own transaction.
update private.rate_limit_rules set max_hits = 1000 where name = 'data_export_member';

-- Download my data ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-00000000aa11');
select is(public.export_my_data() -> 'profiles' -> 0 ->> 'first_name', 'Amina', 'the export holds my profile');
select is(jsonb_array_length(public.export_my_data() -> 'memberships'), 1, 'and my membership');
select is(jsonb_array_length(public.export_my_data() -> 'files'), 1, 'and my files, only mine');
select is(public.export_my_data() -> 'files' -> 0 ->> 'id', '00000000-0000-0000-0000-00000000ac01', 'the right file');
select ok(not (public.export_my_data()::text like '%you2@example%' or public.export_my_data()::text like '%00000000aa12%'),
  'nothing about another member');
reset role;

select set_config('request.jwt.claims', '{"role":"anon"}', true);
set local role anon;
select throws_ok($$ select public.export_my_data() $$, '42501', null, 'anon gets no export');
reset role;

-- Delete my account ----------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-00000000aa11');
select lives_ok($$ select public.request_account_deletion() $$, 'a member asks to delete their account');
select throws_ok($$ select private.delete_account('00000000-0000-0000-0000-00000000aa11') $$, '42501', null,
  'members can''t run the deletion itself');
reset role;

-- Only this test's own accounts (aa11, aa12): a restored copy of staging (F-09) may hold others.
select results_eq($$ select user_id from private.accounts_due_for_deletion(500)
                     where user_id in ('00000000-0000-0000-0000-00000000aa11', '00000000-0000-0000-0000-00000000aa12') $$,
  $$ values ('00000000-0000-0000-0000-00000000aa11'::uuid) $$, 'the job sees the account waiting, and not the one that didn''t ask');
select throws_ok($$ select private.delete_account('00000000-0000-0000-0000-00000000aa11') $$, 'P0001', 'files_still_in_r2',
  'the account isn''t deleted while its files are still in R2');
select private.forget_file(id) from private.account_files('00000000-0000-0000-0000-00000000aa11');
select is(private.delete_account('00000000-0000-0000-0000-00000000aa11'), true, 'once the files are gone, the account is deleted');
select ok(
  not exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-00000000aa11')
  and not exists (select 1 from public.memberships where user_id = '00000000-0000-0000-0000-00000000aa11')
  and not exists (select 1 from auth.users where id = '00000000-0000-0000-0000-00000000aa11'),
  'with everything that was theirs');
select ok(exists (select 1 from public.files where id = '00000000-0000-0000-0000-00000000ac02'), 'another member''s file is untouched');

-- DEC-32: the payment records stay, without the person -----------------------------------------
select results_eq(
  $$ select (select count(*) from public.payments where id = '00000000-0000-0000-0000-00000000ad06' and user_id is null),
            (select count(*) from public.invoices where id = '00000000-0000-0000-0000-00000000ad05' and user_id is null),
            (select count(*) from public.subscriptions where id = '00000000-0000-0000-0000-00000000ad04' and user_id is null),
            (select count(*) from public.refunds where id = '00000000-0000-0000-0000-00000000ad07') $$,
  $$ values (1::bigint, 1::bigint, 1::bigint, 1::bigint) $$,
  'the payment, invoice, membership and refund are kept, with user_id set to null');
select is((select status::text from public.subscriptions where id = '00000000-0000-0000-0000-00000000ad04'), 'ended',
  'the membership is ended, so it can never renew');
select ok(not exists (select 1 from public.billing_customers where id = '00000000-0000-0000-0000-00000000ad01')
          and not exists (select 1 from public.payment_methods where id = '00000000-0000-0000-0000-00000000ad02'),
  'the billing email and the saved card are deleted');
select is((select payment_method_id from public.payments where id = '00000000-0000-0000-0000-00000000ad06'), null,
  'the payment no longer points at a card');
select is((select payload from public.webhook_events where event_key = 'charge.success:you-test-0001'),
  '{"event": "charge.success", "scrubbed": true, "reference": "you-test-0001", "amount": 500000, "status": "success"}'::jsonb,
  'the raw Paystack webhook loses the email, name and card details');
select is((select amount_kobo from public.payments where id = '00000000-0000-0000-0000-00000000ad06'), 500000::bigint,
  'and the amounts are unchanged');
select throws_ok($$ update public.payments set user_id = '00000000-0000-0000-0000-00000000aa12'
                     where id = '00000000-0000-0000-0000-00000000ad06' $$, '42501', 'payment_fields_are_fixed',
  'a kept payment can''t be given to someone else');

-- DEC-32: after 6 years they go ------------------------------------------------------------------
select is((private.expire_payment_records(false) ->> 'deleted')::boolean, false, 'a dry run only counts');
select ok(exists (select 1 from public.payments where id = '00000000-0000-0000-0000-00000000ad08'), 'and deletes nothing');
select ok((private.expire_payment_records(true) ->> 'payments')::int >= 1, 'with the switch on, it deletes');
select ok(not exists (select 1 from public.payments where id = '00000000-0000-0000-0000-00000000ad08')
          and not exists (select 1 from public.refunds where payment_id = '00000000-0000-0000-0000-00000000ad08'),
  'a payment more than 6 years old is gone, with its refund');
select ok(exists (select 1 from public.payments where id = '00000000-0000-0000-0000-00000000ad09')
          and exists (select 1 from public.payments where id = '00000000-0000-0000-0000-00000000ad06'),
  'younger payment records stay');
select ok(exists (select 1 from public.audit_log where action = 'payments.expired'), 'the expiry is in the audit log');

-- DEC-33: Brother/Sister ---------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-00000000aa13');
select throws_ok($$ update public.profiles set gender = 'brother' where id = '00000000-0000-0000-0000-00000000aa13' $$,
  '42501', 'gender_set_by_admin', 'a member can''t change their own Brother/Sister once set');
select throws_ok($$ select public.set_member_gender('00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa13', 'brother') $$,
  '42501', 'not_allowed', 'nor through the admin function');
select pg_temp.act_as('00000000-0000-0000-0000-00000000aa14');
select is(public.set_member_gender('00000000-0000-0000-0000-00000000ab01', '00000000-0000-0000-0000-00000000aa13', 'brother'), 1,
  'an admin can change it; the buddy pair it makes mixed ends');
reset role;
select results_eq(
  $$ select (select gender from public.profiles where id = '00000000-0000-0000-0000-00000000aa13'),
            (select ended_on is not null from public.buddy_pairs where id = '00000000-0000-0000-0000-00000000ae02')::text $$,
  $$ values ('brother'::text, 'true'::text) $$, 'the member is now a brother and the pair has ended');
select is((select count(*)::int from public.audit_log
            where (action = 'profile.gender_changed' and target_id = '00000000-0000-0000-0000-00000000aa13')
               or (action = 'buddy_pair.ended' and target_id = '00000000-0000-0000-0000-00000000ae02')), 2,
  'both are in the audit log');
select is(private.delete_account('00000000-0000-0000-0000-00000000aa12'), false, 'an account that didn''t ask is never deleted');

select * from finish();
rollback;
