-- F-09 (provider side): compare Paystack test-mode transactions with our payments and invoices,
-- read-only. Runs the nightly comparator (public.reconcile_payments) inside a transaction and
-- rolls it back, so no report row and no audit row is kept. Prints counts, then each flagged
-- reference with its statuses (no member ids, names or emails). Before F-09 is on the database, it
-- applies F-09's migration inside the same transaction, so that is rolled back too.
--   psql "$DB_URL" -X -v ON_ERROR_STOP=1 -v listing="$(cat f09-paystack.json)" -f f09-reconcile.sql
-- :listing is f09-paystack-list.mjs's output: {"from", "to", "transactions": [...]}.
\set ON_ERROR_STOP on
\pset footer off
begin;
create temp table f09_listing as select :'listing'::jsonb as j;
-- Before F-09 merges, staging has the old comparator: use this PR's, applied inside this transaction
-- and rolled back with everything else (payment_reconciliations is locked only for these seconds).
select not exists (select 1 from information_schema.columns where table_schema = 'public'
                   and table_name = 'payment_reconciliations' and column_name = 'status_mismatch') as f09_needs_schema \gset
\if :f09_needs_schema
\ir ../../../supabase/migrations/20270221260000_f09_provider_reconciliation.sql
select 'SCHEMA|this PR''s comparator, applied inside this transaction and rolled back';
\endif
create temp table f09_report as
select r.* from f09_listing l,
  lateral public.reconcile_payments((l.j ->> 'from')::timestamptz, (l.j ->> 'to')::timestamptz, l.j -> 'transactions') r;

select format('SUMMARY|window=%s to %s|listed=%s|paid_at_paystack=%s|paid_in_wmt=%s|ok=%s|missing_in_wmt=%s|missing_in_paystack=%s|amount_mismatch=%s|status_mismatch=%s|possible_duplicate=%s',
              r.window_from, r.window_to, jsonb_array_length(l.j -> 'transactions'), r.paystack_count, r.wmt_count, case when r.ok then 'true' else 'false' end,
              jsonb_array_length(r.missing_in_wmt), jsonb_array_length(r.missing_in_paystack),
              jsonb_array_length(r.amount_mismatch), jsonb_array_length(r.status_mismatch),
              jsonb_array_length(r.possible_duplicate)) as line
  from f09_report r, f09_listing l
union all
select * from (
  select format('ITEM|missing_in_wmt|%s|ours=%s', i ->> 'reference', coalesce(i ->> 'our_status', 'none')) from f09_report, jsonb_array_elements(missing_in_wmt) i
  union all
  select format('ITEM|missing_in_paystack|%s', i ->> 'reference') from f09_report, jsonb_array_elements(missing_in_paystack) i
  union all
  select format('ITEM|amount_mismatch|%s|paystack=%s|wmt=%s', i ->> 'reference', i ->> 'paystack_kobo', i ->> 'wmt_kobo') from f09_report, jsonb_array_elements(amount_mismatch) i
  union all
  select format('ITEM|status_mismatch|%s|paystack=%s|wmt=%s|invoice=%s', i ->> 'reference', coalesce(i ->> 'paystack_status', 'none'),
                i ->> 'wmt_status', coalesce(i ->> 'invoice_status', 'none')) from f09_report, jsonb_array_elements(status_mismatch) i
  union all
  select format('ITEM|possible_duplicate|%s|other=%s', i ->> 'reference', i ->> 'other_reference') from f09_report, jsonb_array_elements(possible_duplicate) i
) items;

select id as f09_report_id from f09_report \gset
rollback;
-- Nothing kept: the report row and its audit row went with the rollback.
select format('KEPT|reports=%s|audit=%s',
              (select count(*) from public.payment_reconciliations where id = (:'f09_report_id')::uuid),
              (select count(*) from public.audit_log where action = 'payments.reconciled' and target_id = (:'f09_report_id')::uuid));
