-- PAY-05: run the exact nightly SQL comparator with an isolated synthetic ledger.
-- Do not list the real account's transactions. This intentionally does not exercise
-- Worker networking, the Paystack list endpoint, or append a lasting app report.
\set ON_ERROR_STOP on
begin isolation level repeatable read;
select set_config('wmt.staging_first_name', :'first_name', true) as _test_name \gset
do $$
declare
  v_name text := btrim(current_setting('wmt.staging_first_name'));
  v_user uuid;
  v_space uuid;
  v_window timestamptz := '2099-01-01 00:00:00+00';
  v_prefix text := 'wmt_qa_' || replace(gen_random_uuid()::text, '-', '');
  v_report public.payment_reconciliations;
  v_bank jsonb;
begin
  if v_name = '' then raise exception 'Enter a synthetic member first name'; end if;
  select m.user_id, m.space_id into strict v_user, v_space
    from public.memberships m join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
    join public.profiles p on p.id = m.user_id join auth.users u on u.id = p.id
    where m.status = 'active' and m.role = 'member' and lower(p.first_name) = lower(v_name)
      and lower(u.email) ~ '^(qa-e2e(\+pr[0-9]+)?|wmt-staging-[a-z0-9-]+)@example\.test$';

  -- Verify that the same 48-hour window the nightly algorithm reads contains no other
  -- payments. Repeatable read freezes that snapshot; never print any rows from the check.
  if exists (select 1 from public.payments
        where status = 'success' and paid_at >= v_window and paid_at < v_window + interval '48 hours') then
    raise exception 'QA window is not empty; did not call the comparator';
  end if;
  if exists (select 1 from public.payments where reference in (
      v_prefix || '_match', v_prefix || '_wmt', v_prefix || '_paystack', v_prefix || '_diff')) then
    raise exception 'QA reference collision; did not call the comparator';
  end if;

  insert into public.payments (space_id,user_id,reference,amount_kobo,currency,kind,status,paid_at,verified_at)
    values (v_space,v_user,v_prefix || '_match',500000,'NGN','membership','success',v_window + interval '1 hour',now()),
           (v_space,v_user,v_prefix || '_wmt',  500000,'NGN','membership','success',v_window + interval '1 hour',now()),
           (v_space,v_user,v_prefix || '_diff', 500000,'NGN','membership','success',v_window + interval '1 hour',now());
  -- The input shape is the same reduced projection the Worker passes to the nightly RPC.
  select jsonb_agg(jsonb_build_object('reference', v_prefix || tag, 'status','success',
                                    'amount',amount,'currency','NGN','paid_at',v_window + interval '1 hour'))
    into v_bank from (values ('_match',500000),('_paystack',500000),('_diff',499999)) p(tag,amount);
  v_report := public.reconcile_payments(v_window, v_window + interval '48 hours', v_bank);
  if v_report.ok is distinct from false or v_report.paystack_count is distinct from 3 or v_report.wmt_count is distinct from 3
     or jsonb_array_length(v_report.missing_in_wmt) is distinct from 1
     or jsonb_array_length(v_report.missing_in_paystack) is distinct from 1
     or jsonb_array_length(v_report.amount_mismatch) is distinct from 1
     or v_report.missing_in_wmt #>> '{0,reference}' is distinct from v_prefix || '_paystack'
     or v_report.missing_in_paystack #>> '{0,reference}' is distinct from v_prefix || '_wmt'
     or v_report.amount_mismatch #>> '{0,reference}' is distinct from v_prefix || '_diff' then
    raise exception 'The nightly comparator did not produce the expected three synthetic differences';
  end if;
  raise notice 'Synthetic reconciliation report (%): %', v_window,
    jsonb_build_object('ok', v_report.ok, 'paystack_count', v_report.paystack_count, 'wmt_count', v_report.wmt_count,
      'missing_in_wmt', v_report.missing_in_wmt, 'missing_in_paystack',
      jsonb_build_array((v_report.missing_in_paystack -> 0) - 'user_id' - 'space_id'),
      'amount_mismatch', v_report.amount_mismatch);
end $$;
-- Fixtures, report and audit row must not become visible in app data.
rollback;
