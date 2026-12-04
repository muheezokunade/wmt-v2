-- PAY-05: nightly reconciliation. Done when: the report lists any payment missing on either side.
-- Also amount mismatches, a clean night is ok, and only the Worker runs it; owners and admins read
-- reports. Own rows only (references p5-*, March 2027; F-09 restore test).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(9);

insert into auth.users (id, email) values
  ('f5000000-0000-4000-8000-0000000000e1', 'p5-u1@example.test'),
  ('f5000000-0000-4000-8000-0000000000ea', 'p5-admin@example.test');
insert into public.spaces (id, slug, name) values ('f5000000-0000-4000-8000-0000000000a1', 'p5-pay', 'Pay');
insert into public.memberships (space_id, user_id, role) values
  ('f5000000-0000-4000-8000-0000000000a1', 'f5000000-0000-4000-8000-0000000000e1', 'member'),
  ('f5000000-0000-4000-8000-0000000000a1', 'f5000000-0000-4000-8000-0000000000ea', 'admin');
insert into public.payments (space_id, user_id, reference, amount_kobo, status, paid_at, verified_at) values
  ('f5000000-0000-4000-8000-0000000000a1', 'f5000000-0000-4000-8000-0000000000e1', 'p5-a-matched', 500000, 'success', '2027-03-10 10:00+00', '2027-03-10 10:00+00'),
  ('f5000000-0000-4000-8000-0000000000a1', 'f5000000-0000-4000-8000-0000000000e1', 'p5-b-ours-only', 500000, 'success', '2027-03-10 11:00+00', '2027-03-10 11:00+00'),
  ('f5000000-0000-4000-8000-0000000000a1', 'f5000000-0000-4000-8000-0000000000e1', 'p5-c-still-pending', 500000, 'pending', null, null),
  ('f5000000-0000-4000-8000-0000000000a1', 'f5000000-0000-4000-8000-0000000000e1', 'p5-d-amount', 500000, 'success', '2027-03-10 12:00+00', '2027-03-10 12:00+00');

create function pg_temp.tx(p_ref text, p_amount bigint, p_status text default 'success') returns jsonb language sql as $$
  select jsonb_build_object('reference', p_ref, 'amount', p_amount, 'currency', 'NGN', 'status', p_status, 'paid_at', '2027-03-10T10:00:00Z')
$$;

create temp table night as
select * from public.reconcile_payments('2027-03-09 00:30+00', '2027-03-11 00:30+00', jsonb_build_array(
  pg_temp.tx('p5-a-matched', 500000), pg_temp.tx('p5-c-still-pending', 500000), pg_temp.tx('p5-z-unknown', 500000),
  pg_temp.tx('p5-d-amount', 400000), pg_temp.tx('p5-e-failed', 500000, 'failed')));

select results_eq($$ select r ->> 'reference', r ->> 'our_status' from night, jsonb_array_elements(missing_in_wmt) r order by 1 $$,
  $$ values ('p5-c-still-pending', 'pending'), ('p5-z-unknown', null) $$,
  'paid at Paystack but not with us: a payment still pending here, and one we never started');
select results_eq($$ select r ->> 'reference' from night, jsonb_array_elements(missing_in_paystack) r where r ->> 'reference' like 'p5-%' $$,
  $$ values ('p5-b-ours-only') $$, 'paid with us but missing at Paystack');
select results_eq($$ select r ->> 'reference', (r ->> 'paystack_kobo')::bigint, (r ->> 'wmt_kobo')::bigint from night, jsonb_array_elements(amount_mismatch) r $$,
  $$ values ('p5-d-amount', 400000::bigint, 500000::bigint) $$, 'both paid, different amounts');
select is((select ok from night), false, 'that night is not ok');
select is((select paystack_count from night), 4, 'failed transactions aren''t counted');
select is((select count(*)::int from public.audit_log where action = 'payments.reconciled' and target_id = (select id from night)), 1, 'and it''s audited');

-- A clean window: one payment, matched.
select is((select ok from public.reconcile_payments('2027-03-10 09:30+00', '2027-03-10 10:30+00', jsonb_build_array(pg_temp.tx('p5-a-matched', 500000)))),
  true, 'a night with everything matched is ok');

-- Who --------------------------------------------------------------------------------------------
select set_config('p5.night', (select id::text from night), true);
select set_config('request.jwt.claims', json_build_object('sub', 'f5000000-0000-4000-8000-0000000000e1', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$ select public.reconcile_payments('2027-03-09', '2027-03-10', '[]') $$, '42501', null, 'members can''t run it (only the Worker)');
select is((select count(*)::int from public.payment_reconciliations where id = current_setting('p5.night')::uuid), 0, 'nor read the reports');
reset role;

select * from finish();
rollback;
