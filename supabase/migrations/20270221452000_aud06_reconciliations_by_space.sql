-- AUD-06 (re-audit, 17 Dec): the nightly Paystack report is readable by Space.
--
-- Before: one report row a night for every Space together, and its policy let an owner or admin of ANY
-- Space read it, so one Space's admins saw other Spaces' payment references, amounts and member ids.
--
-- Now:
--   * payment_reconciliations.space_id. reconcile_payments still writes and returns the platform row
--     (space_id null) that the payments Worker alerts on, unchanged, and also writes one row per Space
--     with only the items whose reference is one of that Space's payments.
--   * The policy: a Space's rows to its owners and admins (has_role, so the second sign-in step still
--     counts, F-10); the platform row, which also has Paystack references that match no payment and so
--     no Space, to owners of the WMT Space only.
--   * Existing rows: given the Space of their payments when every reference in them is one Space's;
--     otherwise left as platform rows.

alter table public.payment_reconciliations add column space_id uuid references public.spaces(id) on delete cascade;
create index payment_reconciliations_space_idx on public.payment_reconciliations (space_id, run_at desc);

-- Every payment reference a report mentions.
create function private.reconciliation_references(p_row public.payment_reconciliations) returns setof text
language sql stable set search_path = '' as $$
  select e ->> k
    from (values (p_row.missing_in_wmt), (p_row.missing_in_paystack), (p_row.amount_mismatch),
                 (p_row.status_mismatch), (p_row.possible_duplicate)) l(items),
         jsonb_array_elements(l.items) e,
         (values ('reference'), ('other_reference')) r(k)
   where coalesce(e ->> k, '') <> ''
$$;

-- The items of one list whose reference is one of this Space's payments.
create function private.reconciliation_part(p_items jsonb, p_space uuid) returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(e order by o), '[]'::jsonb)
    from jsonb_array_elements(coalesce(p_items, '[]')) with ordinality as x(e, o)
   where exists (select 1 from public.payments p where p.reference = e ->> 'reference' and p.space_id = p_space)
$$;

-- The one Space every reference in a report belongs to, or null (none, several, or one with no payment).
create function private.reconciliation_space_of(p_row public.payment_reconciliations) returns uuid
language sql stable set search_path = '' as $$
  select case when count(*) > 0 and count(p.id) = count(*) and count(distinct p.space_id) = 1 then min(p.space_id::text)::uuid end
    from private.reconciliation_references(p_row) r(reference)
    left join public.payments p on p.reference = r.reference
$$;

update public.payment_reconciliations r set space_id = private.reconciliation_space_of(r) where r.space_id is null;

drop policy payment_reconciliations_select on public.payment_reconciliations;
create policy payment_reconciliations_select on public.payment_reconciliations for select to authenticated
  using ((space_id is not null and private.has_role(space_id, '{owner,admin}'))
      or (space_id is null and exists (select 1 from public.spaces s where s.slug = 'wmt' and private.has_role(s.id, '{owner}'))));

revoke execute on function private.reconciliation_references(public.payment_reconciliations), private.reconciliation_part(jsonb, uuid),
  private.reconciliation_space_of(public.payment_reconciliations) from public, anon, authenticated;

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
                                              missing_in_wmt, missing_in_paystack, amount_mismatch, status_mismatch,
                                              possible_duplicate, ok)
  with t as (
    -- Every transaction Paystack listed for the window, whatever its status.
    -- Once each: a payment made while we page through the list can push one onto the next page too.
    select distinct on (x ->> 'reference')
           x ->> 'reference' as reference, lower(coalesce(x ->> 'status', '')) as status, (x ->> 'amount')::bigint as amount_kobo,
           upper(coalesce(x ->> 'currency', 'NGN')) as currency, nullif(x ->> 'paid_at', '')::timestamptz as paid_at
      from jsonb_array_elements(coalesce(p_paystack, '[]')) x
     where coalesce(x ->> 'reference', '') <> ''
     order by x ->> 'reference', (lower(coalesce(x ->> 'status', '')) = 'success') desc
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
  ), d as (
    -- A member who may have paid twice. The rule for "twice" stays in one place: the flag a second
    -- membership payment within a day gets when it succeeds (payment.possible_double). Gone once
    -- either payment is refunded. Two payments for one invoice are always a duplicate, and so is one
    -- flagged because two checkouts were open at once (F18-12), however far apart they were paid.
    select p.reference, p.amount_kobo, p.paid_at, o.reference as other_reference
      from public.payments p
      cross join lateral (
        select q.reference from public.payments q
         where q.space_id = p.space_id and q.user_id = p.user_id and q.id <> p.id and q.status = 'success'
           and ((q.invoice_id = p.invoice_id and (q.paid_at, q.id) < (p.paid_at, p.id))
             or (p.kind = 'membership' and q.kind = 'membership' and q.paid_at > p.paid_at - interval '1 day'
                 and exists (select 1 from public.audit_log a
                              where a.space_id = p.space_id and a.target_id = p.id and a.action = 'payment.possible_double'))
             or exists (select 1 from public.audit_log a
                         where a.space_id = p.space_id and a.target_id = p.id and a.action = 'payment.duplicate'
                           and a.details ->> 'other_reference' = q.reference))
         order by (q.invoice_id = p.invoice_id) desc nulls last, abs(extract(epoch from q.paid_at - p.paid_at)), q.id limit 1
      ) o
     where p.status = 'success'
       -- Paid in the window, or paid earlier and only recorded in it (a webhook that came late).
       and ((p.paid_at >= p_from and p.paid_at < p_to) or (p.verified_at >= p_from and p.verified_at < p_to))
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
         coalesce((select jsonb_agg(jsonb_build_object('reference', d.reference, 'amount_kobo', d.amount_kobo, 'paid_at', d.paid_at,
                                                       'other_reference', d.other_reference) order by d.paid_at, d.reference)
                     from d), '[]'),
         false
  returning * into v_row;

  update public.payment_reconciliations
     set ok = (missing_in_wmt = '[]'::jsonb and missing_in_paystack = '[]'::jsonb and amount_mismatch = '[]'::jsonb
               and status_mismatch = '[]'::jsonb and possible_duplicate = '[]'::jsonb)
   where id = v_row.id
  returning * into v_row;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  select null, null, 'payments.reconciled', 'payment_reconciliations', v_row.id,
         jsonb_build_object('ok', v_row.ok, 'missing_in_wmt', jsonb_array_length(v_row.missing_in_wmt),
                            'missing_in_paystack', jsonb_array_length(v_row.missing_in_paystack),
                            'amount_mismatch', jsonb_array_length(v_row.amount_mismatch),
                            'status_mismatch', jsonb_array_length(v_row.status_mismatch),
                            'possible_duplicate', jsonb_array_length(v_row.possible_duplicate));

  -- AUD-06: the same report for each Space, with only that Space's payments, for its own admins.
  -- A reference with no payment here has no Space: it stays in the platform row above only.
  insert into public.payment_reconciliations (space_id, window_from, window_to, paystack_count, wmt_count,
                                              missing_in_wmt, missing_in_paystack, amount_mismatch, status_mismatch,
                                              possible_duplicate, ok)
  select sp.space_id, p_from, p_to,
         (select count(distinct x ->> 'reference')::int from jsonb_array_elements(coalesce(p_paystack, '[]')) x
            join public.payments p on p.reference = x ->> 'reference'
           where lower(coalesce(x ->> 'status', '')) = 'success' and p.space_id = sp.space_id),
         (select count(*)::int from public.payments p
           where p.space_id = sp.space_id and p.status = 'success' and not p.recorded_manually and p.paid_at >= p_from and p.paid_at < p_to),
         private.reconciliation_part(v_row.missing_in_wmt, sp.space_id),
         private.reconciliation_part(v_row.missing_in_paystack, sp.space_id),
         private.reconciliation_part(v_row.amount_mismatch, sp.space_id),
         private.reconciliation_part(v_row.status_mismatch, sp.space_id),
         private.reconciliation_part(v_row.possible_duplicate, sp.space_id),
         false
    from (select distinct p.space_id from public.payments p
           where p.reference in (select private.reconciliation_references(v_row))
              or (p.status = 'success' and not p.recorded_manually and p.paid_at >= p_from and p.paid_at < p_to)) sp;

  update public.payment_reconciliations
     set ok = (missing_in_wmt = '[]'::jsonb and missing_in_paystack = '[]'::jsonb and amount_mismatch = '[]'::jsonb
               and status_mismatch = '[]'::jsonb and possible_duplicate = '[]'::jsonb)
   where space_id is not null and run_at = v_row.run_at and window_from = p_from and window_to = p_to;
  return v_row;
end;
$$;
