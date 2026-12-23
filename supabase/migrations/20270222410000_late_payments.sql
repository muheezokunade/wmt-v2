-- PAY-WRONG (Reviewer, 23 Dec): a transfer that arrives late, and a card that has expired.
--   * claim_pending_payments, the sweep that asks Paystack about payments we haven't heard of, gave up after 30 minutes. A
--     transfer that took longer, whose webhook never came, stayed unpaid here for good. It now keeps asking for 2 days (as
--     far back as the nightly check looks), waiting a quarter of the payment's age each time: about 18 asks in all. Payments
--     from the last 30 minutes still go first, every 2 minutes, exactly as before.
--   * The notice the day before a renewal says when the card on file will have expired, rather than that it will be charged.
--   * my_double_payments: which of their own payments arrived beside another for the same month (F18-12), so the receipt says
--     so. The flag itself stays in the audit log, which only admins read.
-- No row is changed here.
create or replace function public.claim_pending_payments(p_limit integer default 20)
returns table (reference text, attempts integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := private.rules_now();
begin
  -- A lease only matters while its payment is still asked about; older ones are pruned.
  delete from private.payment_sweep_leases where claimed_at < now() - interval '3 days';
  return query
  with due as (
    select p.id, p.reference, p.created_at from public.payments p
      left join private.payment_sweep_leases l on l.payment_id = p.id
     where p.status = 'pending'
       and p.created_at <= v_now - interval '2 minutes'
       and p.created_at > v_now - interval '2 days'
       and (l.payment_id is null or l.lease_until <= now())
     order by (p.created_at > v_now - interval '30 minutes') desc, p.created_at, p.id
     limit least(greatest(coalesce(p_limit, 20), 1), 50)
       for update of p skip locked
  ), leased as (
    insert into private.payment_sweep_leases as l (payment_id, lease_until, attempts, claimed_at)
    select due.id, now() + case when due.created_at > v_now - interval '30 minutes' then interval '2 minutes' else (v_now - due.created_at) / 4 end, 1, now() from due
    on conflict (payment_id) do update
       set lease_until = excluded.lease_until, attempts = l.attempts + 1, claimed_at = excluded.claimed_at
    returning l.payment_id, l.attempts
  )
  select due.reference, leased.attempts from due join leased on leased.payment_id = due.id
   order by (due.created_at > v_now - interval '30 minutes') desc, due.created_at, due.id;
end;
$$;

do $$
declare
  v_fn regprocedure := 'private.renewal_reminders()'::regprocedure;
  def text := pg_get_functiondef(v_fn);
  v_card text := 'm.last4,';
  v_old text := $o$|| '. To use another card, change it in Membership.',$o$;
begin
  if (length(def) - length(replace(def, v_card, ''))) <> 2 * length(v_card) or (length(def) - length(replace(def, v_old, ''))) <> length(v_old) then
    raise exception 'PAY-WRONG: % has changed; update this migration', v_fn;
  end if;
  def := replace(def, v_card, v_card || ' (make_date(m.exp_year, m.exp_month, 1) + interval ''1 month'' <= s.next_charge_at) as card_over,');
  execute replace(def, v_old, $n$|| case when r.card_over then ', but it has expired. Change it in Membership.' else '. To use another card, change it in Membership.' end,$n$);
end $$;

create function public.my_double_payments(p_space uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id from public.payments p
   where p.space_id = p_space and p.user_id = private.current_user_id() and p.status = 'success'
     and exists (select 1 from public.audit_log a where a.target_id = p.id and a.action = 'payment.duplicate')
     and not exists (select 1 from public.audit_log a where a.target_id = p.id and a.action = 'payment.duplicate_kept')
$$;
revoke execute on function public.my_double_payments(uuid) from public, anon, authenticated;
grant execute on function public.my_double_payments(uuid) to authenticated;
