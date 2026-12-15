-- F-09 (provider side): the nightly comparison with Paystack flags the three cases the Reviewer
-- named on #27 (15 Dec, 14:00): paid at Paystack but missing here, here but not at Paystack, and an
-- amount or status that differs. Status covers both sides (theirs failed or reversed while ours is
-- paid, and the other way round) and our own invoice (a paid payment whose invoice is still open).
-- Synthetic rows only (references f9-*, April 2027); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(12);

insert into auth.users (id, email) values ('f9000000-0000-4000-8000-0000000000e1', 'f9-u1@example.test');
insert into public.spaces (id, slug, name) values ('f9000000-0000-4000-8000-0000000000a1', 'f9-pay', 'Pay');
insert into public.memberships (space_id, user_id, role) values
  ('f9000000-0000-4000-8000-0000000000a1', 'f9000000-0000-4000-8000-0000000000e1', 'member');
insert into public.invoices (id, space_id, user_id, amount_kobo, status, paid_at) values
  ('f9000000-0000-4000-8000-0000000001a1', 'f9000000-0000-4000-8000-0000000000a1', 'f9000000-0000-4000-8000-0000000000e1', 500000, 'paid', '2027-04-10 10:00+00'),
  ('f9000000-0000-4000-8000-0000000001a2', 'f9000000-0000-4000-8000-0000000000a1', 'f9000000-0000-4000-8000-0000000000e1', 500000, 'open', null);

create function pg_temp.pay(p_ref text, p_status public.payment_status, p_invoice uuid default null) returns void language sql as $$
  insert into public.payments (space_id, user_id, reference, amount_kobo, status, paid_at, verified_at, invoice_id)
  values ('f9000000-0000-4000-8000-0000000000a1', 'f9000000-0000-4000-8000-0000000000e1', p_ref, 500000, p_status,
          case when p_status in ('success', 'reversed') then '2027-04-10 10:00+00'::timestamptz end,
          case when p_status in ('success', 'reversed') then '2027-04-10 10:00+00'::timestamptz end, p_invoice)
$$;
create function pg_temp.tx(p_ref text, p_status text default 'success', p_amount bigint default 500000) returns jsonb language sql as $$
  select jsonb_build_object('reference', p_ref, 'amount', p_amount, 'currency', 'NGN', 'status', p_status, 'paid_at', '2027-04-10T10:00:00Z')
$$;

select pg_temp.pay('f9-clean', 'success', 'f9000000-0000-4000-8000-0000000001a1');
select pg_temp.pay('f9-ours-only', 'success');
select pg_temp.pay('f9-amount', 'success');
select pg_temp.pay('f9-reversed-there', 'success');      -- refunded or charged back at Paystack, still paid here
select pg_temp.pay('f9-failed-there', 'success');        -- Paystack says it failed
select pg_temp.pay('f9-reversed-here', 'reversed');      -- we reversed it, Paystack still says paid
select pg_temp.pay('f9-invoice-open', 'success', 'f9000000-0000-4000-8000-0000000001a2');

create temp table night as
select * from public.reconcile_payments('2027-04-09 00:30+00', '2027-04-11 00:30+00', jsonb_build_array(
  pg_temp.tx('f9-clean'), pg_temp.tx('f9-theirs-only'), pg_temp.tx('f9-amount', 'success', 400000),
  pg_temp.tx('f9-reversed-there', 'reversed'), pg_temp.tx('f9-failed-there', 'failed'),
  pg_temp.tx('f9-reversed-here'), pg_temp.tx('f9-invoice-open')));
create temp view status_items as
  select r ->> 'reference' as reference, r ->> 'paystack_status' as paystack_status, r ->> 'wmt_status' as wmt_status,
         r ->> 'invoice_status' as invoice_status
    from night, jsonb_array_elements(to_jsonb(night) -> 'status_mismatch') r;

-- The three cases.
select results_eq($$ select r ->> 'reference' from night, jsonb_array_elements(missing_in_wmt) r order by 1 $$,
  $$ values ('f9-theirs-only') $$, 'F-09: paid at Paystack but missing here (only the one we never had)');
select results_eq($$ select r ->> 'reference' from night, jsonb_array_elements(missing_in_paystack) r where r ->> 'reference' like 'f9-%' order by 1 $$,
  $$ values ('f9-ours-only') $$, 'F-09: here but not at Paystack (only the one Paystack has no record of)');
select results_eq($$ select r ->> 'reference' from night, jsonb_array_elements(amount_mismatch) r $$,
  $$ values ('f9-amount') $$, 'F-09: amount different');
select results_eq($$ select reference, paystack_status, wmt_status from status_items where reference <> 'f9-invoice-open' order by 1 $$,
  $$ values ('f9-failed-there', 'failed', 'success'), ('f9-reversed-here', 'success', 'reversed'),
            ('f9-reversed-there', 'reversed', 'success') $$,
  'F-09: status different, either side (failed or reversed at Paystack while paid here; reversed here while paid there)');
select results_eq($$ select reference, paystack_status, wmt_status, invoice_status from status_items where reference = 'f9-invoice-open' $$,
  $$ values ('f9-invoice-open', 'success', 'success', 'open') $$,
  'F-09: status different on our invoice (paid at both ends, invoice still open)');
select is((select ok from night), false, 'F-09: that night is not ok');
select is((select (details ->> 'status_mismatch')::int from public.audit_log
            where action = 'payments.reconciled' and target_id = (select id from night)), 4, 'F-09: the audit row counts the status differences');

-- Each one alone still makes the night not ok; a matching night stays ok.
select is((select ok from public.reconcile_payments('2027-04-10 09:30+00', '2027-04-10 10:30+00',
            jsonb_build_array(pg_temp.tx('f9-invoice-open'), pg_temp.tx('f9-clean'), pg_temp.tx('f9-ours-only'), pg_temp.tx('f9-amount'),
                              pg_temp.tx('f9-reversed-there'), pg_temp.tx('f9-failed-there'))) ), false,
  'F-09: an open invoice on a paid payment alone is not ok');
update public.invoices set status = 'paid', paid_at = '2027-04-10 10:00+00' where id = 'f9000000-0000-4000-8000-0000000001a2';
select is((select ok from public.reconcile_payments('2027-04-10 09:30+00', '2027-04-10 10:30+00',
            jsonb_build_array(pg_temp.tx('f9-clean'), pg_temp.tx('f9-ours-only'), pg_temp.tx('f9-amount'), pg_temp.tx('f9-invoice-open'),
                              pg_temp.tx('f9-reversed-there', 'reversed'), pg_temp.tx('f9-failed-there')))), false,
  'F-09: a reversal at Paystack alone is not ok');
update public.payments set status = 'reversed' where reference in ('f9-reversed-there', 'f9-failed-there');
select is((select ok from public.reconcile_payments('2027-04-10 09:30+00', '2027-04-10 10:30+00',
            jsonb_build_array(pg_temp.tx('f9-clean'), pg_temp.tx('f9-ours-only'), pg_temp.tx('f9-amount'),
                              pg_temp.tx('f9-invoice-open'), pg_temp.tx('f9-reversed-there', 'reversed'),
                              pg_temp.tx('f9-failed-there', 'reversed'), pg_temp.tx('f9-reversed-here', 'reversed')))), true,
  'F-09: when both sides agree, the night is ok');

-- Paystack's in-flight states are not a difference for a payment still pending here.
select pg_temp.pay('f9-pending-both', 'pending');
select is((select jsonb_array_length(to_jsonb(r) -> 'status_mismatch') + jsonb_array_length(r.missing_in_wmt)
             from public.reconcile_payments('2027-04-10 09:30+00', '2027-04-10 10:30+00', jsonb_build_array(pg_temp.tx('f9-pending-both', 'ongoing'))) r),
  0, 'F-09: pending here and in progress at Paystack is not flagged');
select is((select jsonb_array_length(to_jsonb(r) -> 'status_mismatch')
             from public.reconcile_payments('2027-04-10 09:30+00', '2027-04-10 10:30+00', jsonb_build_array(pg_temp.tx('f9-pending-both', 'failed'))) r),
  0, 'F-09: nor is a failed Paystack attempt we never marked paid');

select * from finish();
rollback;
