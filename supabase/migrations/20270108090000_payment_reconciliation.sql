-- PAY-05: nightly reconciliation against Paystack (01 Engineering Design 8.3). Once a night the
-- payments Worker lists Paystack's transactions for the last two days and hands them to
-- reconcile_payments, which compares them with our payments and stores a report:
--   missing_in_wmt       Paystack says paid, but we have no successful payment with that reference
--                        (a webhook never arrived or failed: the member may be without access)
--   missing_in_paystack  we say paid, but Paystack has no successful transaction with it
--   amount_mismatch      both say paid, with different amounts or currencies
-- Done when: the report lists any payment missing on either side. Read by the Worker and owners
-- or admins (A-03 shows it); nobody can change a report.

create table public.payment_reconciliations (
  id                  uuid primary key default gen_random_uuid(),
  run_at              timestamptz not null default now(),
  window_from         timestamptz not null,
  window_to           timestamptz not null,
  paystack_count      integer not null,
  wmt_count           integer not null,
  missing_in_wmt      jsonb not null default '[]',
  missing_in_paystack jsonb not null default '[]',
  amount_mismatch     jsonb not null default '[]',
  ok                  boolean not null,
  constraint payment_reconciliations_window check (window_to > window_from)
);
create index payment_reconciliations_run_idx on public.payment_reconciliations (run_at desc);

alter table public.payment_reconciliations enable row level security;
revoke all on public.payment_reconciliations from public, anon, authenticated;
grant select on public.payment_reconciliations to authenticated;
-- One Paystack account serves every Space, so the report is for owners and admins of any Space.
create policy payment_reconciliations_select on public.payment_reconciliations for select to authenticated
  using (exists (select 1 from public.memberships m
                  where m.user_id = (select private.current_user_id()) and m.status = 'active' and m.role in ('owner', 'admin')));

-- p_paystack: Paystack's transactions in the window, as listed by GET /transaction
-- ([{ reference, status, amount, currency, paid_at }]). Compares successful ones only.
create function public.reconcile_payments(p_from timestamptz, p_to timestamptz, p_paystack jsonb)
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
                                              missing_in_wmt, missing_in_paystack, amount_mismatch, ok)
  with k as (
    select x ->> 'reference' as reference, (x ->> 'amount')::bigint as amount_kobo,
           upper(coalesce(x ->> 'currency', 'NGN')) as currency, nullif(x ->> 'paid_at', '')::timestamptz as paid_at
      from jsonb_array_elements(coalesce(p_paystack, '[]')) x
     where x ->> 'status' = 'success' and coalesce(x ->> 'reference', '') <> ''
  ), w as (
    select p.reference, p.amount_kobo, p.currency, p.paid_at, p.space_id, p.user_id
      from public.payments p
     where p.status = 'success' and p.paid_at >= p_from and p.paid_at < p_to
  )
  select p_from, p_to,
         (select count(*) from k), (select count(*) from w),
         -- Paystack says paid; we don't have it as paid (looked up over all time, not just the window).
         coalesce((select jsonb_agg(jsonb_build_object('reference', k.reference, 'amount_kobo', k.amount_kobo, 'paid_at', k.paid_at,
                                                       'our_status', p.status) order by k.paid_at, k.reference)
                     from k left join public.payments p on p.reference = k.reference
                    where p.id is null or p.status <> 'success'), '[]'),
         -- We say paid in the window; Paystack's list for the window doesn't have it.
         coalesce((select jsonb_agg(jsonb_build_object('reference', w.reference, 'amount_kobo', w.amount_kobo, 'paid_at', w.paid_at,
                                                       'space_id', w.space_id, 'user_id', w.user_id) order by w.paid_at, w.reference)
                     from w where not exists (select 1 from k where k.reference = w.reference)), '[]'),
         coalesce((select jsonb_agg(jsonb_build_object('reference', k.reference, 'paystack_kobo', k.amount_kobo, 'wmt_kobo', p.amount_kobo,
                                                       'paystack_currency', k.currency, 'wmt_currency', p.currency) order by k.reference)
                     from k join public.payments p on p.reference = k.reference and p.status = 'success'
                    where p.amount_kobo <> k.amount_kobo or p.currency <> k.currency), '[]'),
         false
  returning * into v_row;

  update public.payment_reconciliations
     set ok = (missing_in_wmt = '[]'::jsonb and missing_in_paystack = '[]'::jsonb and amount_mismatch = '[]'::jsonb)
   where id = v_row.id
  returning * into v_row;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  select null, null, 'payments.reconciled', 'payment_reconciliations', v_row.id,
         jsonb_build_object('ok', v_row.ok, 'missing_in_wmt', jsonb_array_length(v_row.missing_in_wmt),
                            'missing_in_paystack', jsonb_array_length(v_row.missing_in_paystack),
                            'amount_mismatch', jsonb_array_length(v_row.amount_mismatch));
  return v_row;
end;
$$;

revoke execute on function public.reconcile_payments(timestamptz, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.reconcile_payments(timestamptz, timestamptz, jsonb) to service_role;
