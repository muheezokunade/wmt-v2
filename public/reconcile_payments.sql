-- public.reconcile_payments(p_from timestamp with time zone, p_to timestamp with time zone, p_paystack jsonb)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270108090000_payment_reconciliation.sql
--   20270202130000_admin_payments.sql
--   20270221260000_f09_provider_reconciliation.sql
--   20270221330000_pay05_nightly_duplicates.sql
--   20270221410000_f18_12_duplicate_checkout.sql
--   20270221452000_aud06_reconciliation_by_space.sql

CREATE OR REPLACE FUNCTION public.reconcile_payments(p_from timestamp with time zone, p_to timestamp with time zone, p_paystack jsonb)
 RETURNS payment_reconciliations
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_all public.payment_reconciliations := private.reconcile_account(p_from, p_to, p_paystack);
  v_holder uuid := (select id from public.spaces where slug = 'wmt');
begin
  insert into public.payment_reconciliations (space_id, run_at, window_from, window_to, paystack_count, wmt_count, missing_in_wmt,
                                              missing_in_paystack, amount_mismatch, status_mismatch, possible_duplicate, ok)
  select s.id, v_all.run_at, v_all.window_from, v_all.window_to, k.n, w.n, l.missing_in_wmt, l.missing_in_paystack, l.amount_mismatch,
         l.status_mismatch, l.possible_duplicate,
         '[]'::jsonb = all (array[l.missing_in_wmt, l.missing_in_paystack, l.amount_mismatch, l.status_mismatch, l.possible_duplicate])
    from public.spaces s
    cross join lateral (
      select private.reconciliation_items(v_all.missing_in_wmt, s.id, v_holder) as missing_in_wmt,
             private.reconciliation_items(v_all.missing_in_paystack, s.id, v_holder) as missing_in_paystack,
             private.reconciliation_items(v_all.amount_mismatch, s.id, v_holder) as amount_mismatch,
             private.reconciliation_items(v_all.status_mismatch, s.id, v_holder) as status_mismatch,
             private.reconciliation_items(v_all.possible_duplicate, s.id, v_holder) as possible_duplicate) l
    -- Counted as the comparison counts them: each paid transaction once, and our payments Paystack took in the window.
    cross join lateral (
      select count(distinct x ->> 'reference') as n
        from jsonb_array_elements(coalesce(p_paystack, '[]')) x left join public.payments p on p.reference = x ->> 'reference'
       where lower(coalesce(x ->> 'status', '')) = 'success' and coalesce(x ->> 'reference', '') <> '' and coalesce(p.space_id, v_holder) = s.id) k
    cross join lateral (
      select count(*) as n from public.payments p
       where p.space_id = s.id and p.status = 'success' and not p.recorded_manually and p.paid_at >= p_from and p.paid_at < p_to) w
   -- Every Space that has taken a payment through Paystack, and the account's own.
   where s.id = v_holder or exists (select 1 from public.payments p where p.space_id = s.id and not p.recorded_manually);
  return v_all;
end;
$function$;
