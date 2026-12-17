-- PAY-05: the nightly comparison with Paystack finds each kind of mismatch, possible duplicates
-- included, and changes nothing but its own report and one audit row.
-- Own rows only (references p5d-*, May 2027); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(13);

insert into auth.users (id, email)
select ('f5d00000-0000-4000-8000-0000000000e' || n)::uuid, 'p5d-u' || n || '@example.test' from generate_series(1, 6) n;
insert into public.spaces (id, slug, name) values ('f5d00000-0000-4000-8000-0000000000a1', 'p5d-pay', 'Pay');
insert into public.memberships (space_id, user_id, role)
select 'f5d00000-0000-4000-8000-0000000000a1', ('f5d00000-0000-4000-8000-0000000000e' || n)::uuid, 'member' from generate_series(1, 6) n;

-- As a payment really arrives: pending first, then paid (which is when a second one is flagged).
create function pg_temp.pay(p_user integer, p_ref text, p_paid timestamptz, p_invoice uuid default null, p_kind text default 'membership')
returns void language plpgsql as $$
begin
  execute format('insert into public.payments (space_id, user_id, reference, amount_kobo, status, invoice_id, kind)
                  values ($1, $2, $3, 500000, ''pending'', $4, %L)', p_kind)
    using 'f5d00000-0000-4000-8000-0000000000a1'::uuid, ('f5d00000-0000-4000-8000-0000000000e' || p_user)::uuid, p_ref, p_invoice;
  update public.payments set status = 'success', paid_at = p_paid, verified_at = p_paid where reference = p_ref;
end $$;
create function pg_temp.tx(p_ref text, p_amount bigint default 500000) returns jsonb language sql as $$
  select jsonb_build_object('reference', p_ref, 'amount', p_amount, 'currency', 'NGN', 'status', 'success', 'paid_at', '2027-05-10T10:00:00Z')
$$;

select pg_temp.pay(1, 'p5d-clean',     '2027-05-10 10:00+00');
select pg_temp.pay(2, 'p5d-ours-only', '2027-05-10 10:00+00');
select pg_temp.pay(3, 'p5d-amount',    '2027-05-10 10:00+00');
select pg_temp.pay(4, 'p5d-first',     '2027-05-10 10:00+00');
select pg_temp.pay(4, 'p5d-second',    '2027-05-10 10:05+00');
-- Last month's renewal and this month's: not a duplicate.
select pg_temp.pay(5, 'p5d-april',     '2027-04-10 10:00+00');
select pg_temp.pay(5, 'p5d-may',       '2027-05-10 10:00+00');

create function pg_temp.money() returns text language sql as $$
  select md5(concat_ws('|', (select string_agg(p::text, ',' order by p.id) from public.payments p),
    (select string_agg(i::text, ',' order by i.id) from public.invoices i),
    (select string_agg(s::text, ',' order by s.id) from public.subscriptions s),
    (select string_agg(r::text, ',' order by r.id) from public.refunds r)))
$$;
create temp table before as select pg_temp.money() as money, (select count(*) from public.audit_log) as audit,
  -- The whole account's; each Space's own is AUD-06's (aud06_reconciliation_by_space.test.sql).
  (select count(*) from public.payment_reconciliations where space_id is null) as reports;

create temp table night as
select * from public.reconcile_payments('2027-05-09 00:30+00', '2027-05-11 00:30+00', jsonb_build_array(
  pg_temp.tx('p5d-clean'), pg_temp.tx('p5d-theirs-only'), pg_temp.tx('p5d-theirs-only'), pg_temp.tx('p5d-amount', 400000),
  pg_temp.tx('p5d-first'), pg_temp.tx('p5d-second'), pg_temp.tx('p5d-may')));

select results_eq($$ select r ->> 'reference' from night, jsonb_array_elements(missing_in_wmt) r $$,
  $$ values ('p5d-theirs-only') $$, 'PAY-05: paid at Paystack, not recorded here; listed once though Paystack''s pages gave it twice');
select is((select paystack_count from night), 6, 'PAY-05: and counted once');
select results_eq($$ select r ->> 'reference' from night, jsonb_array_elements(missing_in_paystack) r $$,
  $$ values ('p5d-ours-only') $$, 'PAY-05: recorded here, not paid at Paystack');
select results_eq($$ select r ->> 'reference', (r ->> 'paystack_kobo')::int, (r ->> 'wmt_kobo')::int from night, jsonb_array_elements(amount_mismatch) r $$,
  $$ values ('p5d-amount', 400000, 500000) $$, 'PAY-05: wrong amount');
select results_eq($$ select r ->> 'reference', r ->> 'other_reference' from night, jsonb_array_elements(to_jsonb(night) -> 'possible_duplicate') r $$,
  $$ values ('p5d-second', 'p5d-first') $$, 'PAY-05: a duplicate, with the payment it duplicates (and not last month''s renewal)');
select is((select ok from night), false, 'PAY-05: that night is not ok');

select is(pg_temp.money(), (select money from before), 'PAY-05: no payment, invoice, membership or refund changed');
select is((select count(*) from public.audit_log) - (select audit from before), 1::bigint, 'PAY-05: one audit row added');
select is((select count(*) from public.payment_reconciliations where space_id is null) - (select reports from before), 1::bigint, 'PAY-05: one report added');

-- A duplicate alone makes the night not ok; refunding either one settles it.
create function pg_temp.pair() returns public.payment_reconciliations language sql as $$
  select public.reconcile_payments('2027-05-10 10:01+00', '2027-05-10 10:30+00', jsonb_build_array(pg_temp.tx('p5d-second')))
$$;
select is((pg_temp.pair()).ok, false, 'PAY-05: a duplicate on its own is not ok');
update public.payments set status = 'reversed' where reference = 'p5d-first';
select is((pg_temp.pair()).ok, true, 'PAY-05: once the other payment is refunded, the night is ok');

-- Two payments for one invoice, whatever it was for, and a late webhook recorded in the window.
insert into public.invoices (id, space_id, user_id, amount_kobo, status, paid_at) values
  ('f5d00000-0000-4000-8000-0000000001a1', 'f5d00000-0000-4000-8000-0000000000a1', 'f5d00000-0000-4000-8000-0000000000e6', 500000, 'paid', '2027-05-02 10:00+00');
select pg_temp.pay(6, 'p5d-invoice-1', '2027-05-02 10:00+00', 'f5d00000-0000-4000-8000-0000000001a1');
select pg_temp.pay(6, 'p5d-invoice-2', '2027-05-05 10:00+00', 'f5d00000-0000-4000-8000-0000000001a1');
select results_eq($$ select r ->> 'reference', r ->> 'other_reference'
    from jsonb_array_elements(to_jsonb(public.reconcile_payments('2027-05-04', '2027-05-06', jsonb_build_array(pg_temp.tx('p5d-invoice-2')))) -> 'possible_duplicate') r $$,
  $$ values ('p5d-invoice-2', 'p5d-invoice-1') $$, 'PAY-05: a second payment for one invoice is a duplicate, days apart');
update public.payments set verified_at = '2027-05-20 10:00+00' where reference = 'p5d-second';
update public.payments set status = 'success' where reference = 'p5d-first';
select is(jsonb_array_length(to_jsonb(public.reconcile_payments('2027-05-19 12:00+00', '2027-05-21 00:30+00', '[]')) -> 'possible_duplicate'), 1,
  'PAY-05: paid earlier but recorded tonight is still caught');

select * from finish();
rollback;
