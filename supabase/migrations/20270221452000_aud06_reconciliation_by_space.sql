-- AUD-06 (#27, 17 Dec): the nightly check with Paystack, split by Space.
-- Before: one report covered every Space, and the rule on it only asked "is this person an owner or admin of some
-- Space?". So an admin of one Space could read another's payment references, amounts and member ids.
-- Now each Space has its own report, and only that Space's owner and admins (with the second step) can read it.
--   * The comparison itself is unchanged. It moves to private.reconcile_account, whose whole-account report is still
--     kept (space_id empty) for the Worker's log and for us. Nobody can read that one through the app.
--   * public.reconcile_payments, which the Worker calls, runs it and then writes one report per Space.
--   * Money on Paystack that we have no payment for belongs to no Space we know. It goes to the Space that holds the
--     Paystack account: WMT (Dec-55, one account for every Space).
--   * Reports from before this one covered every Space, so admins no longer see them. The next night makes new ones.
alter table public.payment_reconciliations add column space_id uuid references public.spaces (id) on delete cascade;
create index payment_reconciliations_space_idx on public.payment_reconciliations (space_id, run_at desc);

drop policy payment_reconciliations_select on public.payment_reconciliations;
create policy payment_reconciliations_select on public.payment_reconciliations for select to authenticated
  using (space_id is not null and private.has_role(space_id, '{owner,admin}'));

alter function public.reconcile_payments(timestamptz, timestamptz, jsonb) set schema private;
alter function private.reconcile_payments(timestamptz, timestamptz, jsonb) rename to reconcile_account;
revoke execute on function private.reconcile_account(timestamptz, timestamptz, jsonb) from public, anon, authenticated, service_role;

-- The items of one list that belong to a Space. A reference we have no payment for belongs to p_holder.
create function private.reconciliation_items(p_items jsonb, p_space uuid, p_holder uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(i.item order by i.n), '[]'::jsonb)
    from jsonb_array_elements(p_items) with ordinality i(item, n)
    left join public.payments p on p.reference = i.item ->> 'reference'
   where coalesce(p.space_id, p_holder) = p_space
$$;
revoke execute on function private.reconciliation_items(jsonb, uuid, uuid) from public, anon, authenticated;

create function public.reconcile_payments(p_from timestamptz, p_to timestamptz, p_paystack jsonb)
returns public.payment_reconciliations
language plpgsql
security definer
set search_path = ''
as $$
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
$$;
revoke execute on function public.reconcile_payments(timestamptz, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.reconcile_payments(timestamptz, timestamptz, jsonb) to service_role;
