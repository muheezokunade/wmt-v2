-- PAY-05: run the exact nightly SQL comparator with an isolated synthetic ledger.
-- Do not list the real account's transactions. This intentionally does not exercise
-- Worker networking, the Paystack list endpoint, or append a lasting app report (f09-paystack in
-- Staging proofs lists the real test-mode account). Proves each difference is found and nothing else moves.
\set ON_ERROR_STOP on
begin isolation level repeatable read;
select set_config('wmt.staging_first_name', :'first_name', true) as _test_name \gset
-- A fingerprint of every money row, to prove the comparator only reads them.
create function pg_temp.qa_money() returns text language sql as $$
  select md5(concat_ws('|', (select string_agg(md5(p::text), '' order by p.id) from public.payments p),
    (select string_agg(md5(i::text), '' order by i.id) from public.invoices i),
    (select string_agg(md5(s::text), '' order by s.id) from public.subscriptions s),
    (select string_agg(md5(r::text), '' order by r.id) from public.refunds r)))
$$;
do $$
declare
  v_name text := btrim(current_setting('wmt.staging_first_name'));
  v_user uuid;
  v_space uuid;
  v_window timestamptz := '2099-01-01 00:00:00+00';
  v_prefix text := 'wmt_qa_' || replace(gen_random_uuid()::text, '-', '');
  v_report public.payment_reconciliations;
  v_bank jsonb;
  v_invoice uuid;
  v_tag text;
  v_at interval := interval '1 hour';
  v_before text;
  v_audit bigint;
  v_reports bigint;
  v_found text;
begin
  if v_name = '' then raise exception 'Enter a synthetic member first name'; end if;
  select m.user_id, m.space_id into strict v_user, v_space
    from public.memberships m join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
    join public.profiles p on p.id = m.user_id join auth.users u on u.id = p.id
    where m.status = 'active' and m.role = 'member' and lower(p.first_name) = lower(v_name)
      and lower(u.email) ~ '^(qa-e2e(\+pr[0-9]+)?|wmt-staging-[a-z0-9-]+)@example\.test$';

  -- Verify that the far-future window used here contains no other
  -- payments. Repeatable read freezes that snapshot; never print any rows from the check.
  if exists (select 1 from public.payments
        where status = 'success' and paid_at >= v_window and paid_at < v_window + interval '90 days') then
    raise exception 'QA window is not empty; did not call the comparator';
  end if;
  if exists (select 1 from public.payments where reference like replace(v_prefix, '_', '\_') || '%') then
    raise exception 'QA reference collision; did not call the comparator';
  end if;

  -- Ten days apart per case, so the only pair within a day is the duplicate. Pending first, then
  -- paid, as a payment really arrives: that is when a second one is flagged.
  insert into public.invoices (space_id,user_id,amount_kobo,currency,kind,status)
    values (v_space,v_user,500000,'NGN','membership','open') returning id into v_invoice;
  insert into public.payments (space_id,user_id,reference,amount_kobo,currency,kind,status,invoice_id)
    select v_space,v_user,v_prefix || tag,500000,'NGN','membership','pending',case when tag = '_invoice' then v_invoice end
      from unnest(array['_match','_wmt','_diff','_reversed','_invoice','_first','_second']) tag;
  foreach v_tag in array array['_match','_wmt','_diff','_reversed','_invoice','_first','_second'] loop
    update public.payments
       set status = 'success', verified_at = v_window + v_at, paid_at = v_window + v_at
     where reference = v_prefix || v_tag;
    v_at := v_at + case when v_tag = '_first' then interval '5 minutes' else interval '10 days' end;
  end loop;

  v_before := pg_temp.qa_money();
  select count(*) into v_audit from public.audit_log;
  select count(*) into v_reports from public.payment_reconciliations where space_id is null;
  -- The input shape is the same reduced projection the Worker passes to the nightly RPC.
  select jsonb_agg(jsonb_build_object('reference', v_prefix || tag, 'status',state,
                                    'amount',amount,'currency','NGN','paid_at',v_window + interval '1 hour'))
    into v_bank from (values ('_match','success',500000),('_paystack','success',500000),('_diff','success',499999),
      ('_reversed','reversed',500000),('_invoice','success',500000),('_first','success',500000),('_second','success',500000)) p(tag,state,amount);
  v_report := public.reconcile_payments(v_window, v_window + interval '90 days', v_bank);

  select string_agg(kind || ':' || replace(item ->> 'reference', v_prefix || '_', ''), ' ' order by kind, item ->> 'reference') into v_found
    from (select 'missing_in_wmt' as kind, jsonb_array_elements(v_report.missing_in_wmt) as item
          union all select 'missing_in_paystack', jsonb_array_elements(v_report.missing_in_paystack)
          union all select 'amount_mismatch', jsonb_array_elements(v_report.amount_mismatch)
          union all select 'status_mismatch', jsonb_array_elements(v_report.status_mismatch)
          union all select 'possible_duplicate', jsonb_array_elements(v_report.possible_duplicate)) found;
  if v_report.ok is distinct from false or v_report.paystack_count is distinct from 6 or v_report.wmt_count is distinct from 7
     or v_found is distinct from 'amount_mismatch:diff missing_in_paystack:wmt missing_in_wmt:paystack possible_duplicate:second status_mismatch:invoice status_mismatch:reversed' then
    raise exception 'The nightly comparator did not produce exactly the expected synthetic differences: %', v_found;
  end if;
  if v_report.possible_duplicate #>> '{0,other_reference}' is distinct from v_prefix || '_first' then
    raise exception 'The duplicate does not name the payment it duplicates';
  end if;
  if pg_temp.qa_money() is distinct from v_before then
    raise exception 'The comparator changed a payment, invoice, membership or refund';
  end if;
  if (select count(*) from public.audit_log) <> v_audit + 1 or (select count(*) from public.payment_reconciliations where space_id is null) <> v_reports + 1 then
    raise exception 'The comparator wrote more than its own report and one audit row';
  end if;
  raise notice 'PAY-05 nightly check proved: %. The matching payment was not listed. Payments, invoices, memberships and refunds unchanged; one report and one audit row written. Rolling back.', v_found;
end $$;
-- Fixtures, report and audit row must not become visible in app data.
rollback;
