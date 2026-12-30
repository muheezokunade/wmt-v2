-- Read-only (Reviewer, 30 Dec): did the nightly comparison with Paystack run and finish, and did it find a difference?
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Times and counts only: no member, amount or reference.
\set ON_ERROR_STOP 1
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\echo '1. In a word'
with runs as (select * from private.job_runs where job = 'payments_reconcile'), last as (
  select (select max(finished_at) from runs where ok) as good, (select max(run_at) from public.payment_reconciliations where space_id is null) as saved)
select case when good is null or saved is null then 'NEVER RUN'
            when least(good, saved) < now() - interval '25 hours 30 minutes' then 'LATE: no good run in the last night'
            when (select ok from public.payment_reconciliations where space_id is null order by run_at desc limit 1) then 'RAN, no difference'
            else 'RAN, DIFFERENCES FOUND: see 2 and 3' end as answer,
       to_char(saved at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI') as latest_lagos from last;
\echo '2. The last seven nights: the comparison saved each time (none for a night: it did not finish)'
select to_char(run_at at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI') as lagos, paystack_count as paid_at_paystack, wmt_count as paid_in_wmt, ok as no_difference,
       jsonb_array_length(missing_in_wmt) as not_in_wmt, jsonb_array_length(missing_in_paystack) as not_at_paystack,
       jsonb_array_length(amount_mismatch) as other_amount, jsonb_array_length(status_mismatch) as other_status, jsonb_array_length(possible_duplicate) as maybe_twice
  from public.payment_reconciliations where space_id is null and run_at > now() - interval '7 days' order by run_at desc;
\echo '3. Paid at Paystack and not in WMT on any night of the last thirty days: how many still are not'
select count(distinct x ->> 'reference') as found, count(distinct x ->> 'reference') filter (where p.id is null) as still_not_in_wmt,
       count(distinct x ->> 'reference') filter (where p.status in ('pending', 'failed', 'abandoned')) as in_wmt_but_not_paid
  from public.payment_reconciliations r cross join lateral jsonb_array_elements(r.missing_in_wmt) x
  left join public.payments p on p.reference = x ->> 'reference'
 where r.space_id is null and r.run_at > now() - interval '30 days';
\echo '4. Runs that failed in the last seven days'
select to_char(finished_at at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI') as lagos, error_code from private.job_runs
 where job = 'payments_reconcile' and not ok and finished_at > now() - interval '7 days' order by finished_at desc;
rollback;
