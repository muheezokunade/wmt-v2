-- F-09 (provider side, #27 15 Dec): the nightly comparison with Paystack (PAY-05) now reports a
-- status difference as its own list, and checks our own invoice too.
--
-- Before: only Paystack's successful transactions were compared. A payment paid here but failed or
-- reversed at Paystack came out as "missing at Paystack"; one reversed here but paid at Paystack came
-- out as "missing here"; and a paid payment whose invoice was still open wasn't caught at all, so the
-- night reported ok.
--
-- Now:
--   missing_in_wmt       Paystack says paid; we have no payment, or ours is still pending.
--   missing_in_paystack  we say paid in the window; Paystack has no transaction with that reference.
--   amount_mismatch      both say paid; amount or currency differ (unchanged).
--   status_mismatch      both have it, one says paid and the other doesn't (failed, abandoned or
--                        reversed, or still in progress at Paystack while paid here); or ours is paid
--                        and its invoice isn't.
-- ok needs all four empty. The Worker side is unchanged: it already sends every status.

alter table public.payment_reconciliations add column status_mismatch jsonb not null default '[]'::jsonb;

create or replace function public.reconcile_payments(p_from timestamptz, p_to timestamptz, p_paystack jsonb)
returns public.payment_reconciliations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.payment_reconciliations;
begin
  if p_to <= p_from then raise exception 'bad_window' using errcode = '22023'; end if;

  insert into public.payment_reconciliations (window_from, window_to, paystack_count, wmt_count,
                                              missing_in_wmt, missing_in_paystack, amount_mismatch, status_mismatch, ok)
  with t as (
    -- Every transaction Paystack listed for the window, whatever its status.
    select x ->> 'reference' as reference, lower(coalesce(x ->> 'status', '')) as status, (x ->> 'amount')::bigint as amount_kobo,
           upper(coalesce(x ->> 'currency', 'NGN')) as currency, nullif(x ->> 'paid_at', '')::timestamptz as paid_at
      from jsonb_array_elements(coalesce(p_paystack, '[]')) x
     where coalesce(x ->> 'reference', '') <> ''
  ), k as (
    select * from t where status = 'success'
  ), w as (
    select p.reference, p.amount_kobo, p.currency, p.paid_at, p.space_id, p.user_id
      from public.payments p
     where p.status = 'success' and not p.recorded_manually and p.paid_at >= p_from and p.paid_at < p_to
  ), c as (
    -- Ours to check for a status difference: those Paystack listed, and those we say were paid in the window.
    select p.id, p.reference, p.status, p.invoice_id
      from public.payments p where p.reference in (select t.reference from t)
    union
    select p.id, p.reference, p.status, p.invoice_id
      from public.payments p
     where p.status = 'success' and not p.recorded_manually and p.paid_at >= p_from and p.paid_at < p_to
  ), s as (
    select c.reference, ps.status as paystack_status, c.status::text as wmt_status, i.status as invoice_status
      from c
      left join lateral (select t.status from t where t.reference = c.reference
                          order by (t.status = 'success') desc limit 1) ps on true
      left join public.invoices i on i.id = c.invoice_id
     where (ps.status is not null and c.status = 'success' and ps.status <> 'success')
        or (ps.status = 'success' and c.status in ('failed', 'abandoned', 'reversed'))
        or (c.status = 'success' and i.id is not null and i.status <> 'paid')
  )
  select p_from, p_to,
         (select count(*) from k), (select count(*) from w),
         -- Paystack says paid; we never had it, or ours is still pending (looked up over all time).
         coalesce((select jsonb_agg(jsonb_build_object('reference', k.reference, 'amount_kobo', k.amount_kobo, 'paid_at', k.paid_at,
                                                       'our_status', p.status) order by k.paid_at, k.reference)
                     from k left join public.payments p on p.reference = k.reference
                    where p.id is null or p.status = 'pending'), '[]'),
         -- We say paid in the window; Paystack has no transaction with that reference at all.
         coalesce((select jsonb_agg(jsonb_build_object('reference', w.reference, 'amount_kobo', w.amount_kobo, 'paid_at', w.paid_at,
                                                       'space_id', w.space_id, 'user_id', w.user_id) order by w.paid_at, w.reference)
                     from w where not exists (select 1 from t where t.reference = w.reference)), '[]'),
         coalesce((select jsonb_agg(jsonb_build_object('reference', k.reference, 'paystack_kobo', k.amount_kobo, 'wmt_kobo', p.amount_kobo,
                                                       'paystack_currency', k.currency, 'wmt_currency', p.currency) order by k.reference)
                     from k join public.payments p on p.reference = k.reference and p.status = 'success'
                    where p.amount_kobo <> k.amount_kobo or p.currency <> k.currency), '[]'),
         coalesce((select jsonb_agg(jsonb_build_object('reference', s.reference, 'paystack_status', s.paystack_status,
                                                       'wmt_status', s.wmt_status, 'invoice_status', s.invoice_status) order by s.reference)
                     from s), '[]'),
         false
  returning * into v_row;

  update public.payment_reconciliations
     set ok = (missing_in_wmt = '[]'::jsonb and missing_in_paystack = '[]'::jsonb and amount_mismatch = '[]'::jsonb
               and status_mismatch = '[]'::jsonb)
   where id = v_row.id
  returning * into v_row;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  select null, null, 'payments.reconciled', 'payment_reconciliations', v_row.id,
         jsonb_build_object('ok', v_row.ok, 'missing_in_wmt', jsonb_array_length(v_row.missing_in_wmt),
                            'missing_in_paystack', jsonb_array_length(v_row.missing_in_paystack),
                            'amount_mismatch', jsonb_array_length(v_row.amount_mismatch),
                            'status_mismatch', jsonb_array_length(v_row.status_mismatch));
  return v_row;
end;
$$;
revoke execute on function public.reconcile_payments(timestamptz, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.reconcile_payments(timestamptz, timestamptz, jsonb) to service_role;
