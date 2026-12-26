-- REFUND-TOLD (Reviewer, 23 Dec): a member hears about their refund once, when Paystack says it has gone through, and nobody is asked to
-- pay straight after being refunded in full. `refunded_kobo` is set while a membership is unpaid because its payment was refunded, so
-- Membership, Today and the reminders all go by the same fact.

-- Both tables are taken before anything changes. It waits up to 2 seconds for the first, holding nothing, then takes the second at once
-- or lets go of both and tries again: someone may hold the second and want the first. After 60 seconds it stops, nothing done.
do $$
declare
  v_until constant timestamptz := clock_timestamp() + interval '60 seconds';
begin
  perform set_config('lock_timeout', '2s', true);
  loop
    begin
      lock table public.subscriptions in access exclusive mode;
      lock table public.audit_log in share row exclusive mode nowait;
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_until then raise; end if;
    end;
    perform pg_sleep(0.05 + random() * 0.2);
  end loop;
end $$;

alter table public.subscriptions add column refunded_kobo bigint check (refunded_kobo > 0);
comment on column public.subscriptions.refunded_kobo is
  'REFUND-TOLD: the full refund that left this membership unpaid. Empty again once the status or the paid period changes.';

create function private.refund_told()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  p public.payments;
begin
  select * into p from public.payments where id = new.target_id;
  if p.kind = 'membership' and (new.details ->> 'full')::boolean then
    -- apply_payment_reversal ends the period at this moment only when nothing paid is left.
    update public.subscriptions s set refunded_kobo = p.amount_kobo
     where s.space_id = p.space_id and s.user_id = p.user_id and s.status = 'past_due' and s.current_period_end = private.rules_now();
  end if;
  perform private.queue_notification(p.space_id, p.user_id, 'system', 'Your refund is on its way',
    private.money_text((new.details ->> 'amount_kobo')::bigint, p.currency) || ' has been sent back. It can take 3 to 10 working days.',
    '/you/membership', 'refund:' || p.id || ':' || (new.details ->> 'refunded_before_kobo'));
  return null;
exception when others then
  -- This runs inside the refund itself, and a notice must never undo one. The code only.
  raise warning 'REFUND-TOLD: no notice for payment %: %', new.target_id, sqlstate;
  return null;
end;
$$;
revoke all on function private.refund_told() from public, anon, authenticated;
create trigger refund_told after insert on public.audit_log for each row
  when (new.action = 'payment.refund' and new.space_id is not null) execute function private.refund_told();

create function private.refund_over()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.refunded_kobo := null;
  return new;
end;
$$;
revoke all on function private.refund_over() from public, anon, authenticated;
create trigger refund_over before update on public.subscriptions for each row
  when (old.refunded_kobo is not null
        and (new.status not in ('past_due', 'blocked') or new.current_period_end is distinct from old.current_period_end))
  execute function private.refund_over();

-- The two reminders that would ask for the money again.
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) <> length(p_old) then
    raise exception 'REFUND-TOLD: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $$;
select pg_temp.patch('public.claim_renewals(integer)'::regprocedure,
$o$s.payment_method_id, s.current_period_end, p.id as plan_id$o$, $n$s.payment_method_id, s.current_period_end, s.refunded_kobo, p.id as plan_id$n$);
select pg_temp.patch('public.claim_renewals(integer)'::regprocedure,
$o$      perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your membership is due',
        'Pay ' || private.money_text(r.amount_kobo, r.currency) || ' from Membership within 5 days to keep ticking.',
        '/you/membership', 'renew-link:' || r.id || ':' || (r.current_period_end at time zone 'Africa/Lagos')::date, true);
$o$,
$n$      -- REFUND-TOLD: not to someone who has just had their money back; Membership says what to do if they want to stay.
      if r.refunded_kobo is null then
        perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your membership is due',
          'Pay ' || private.money_text(r.amount_kobo, r.currency) || ' from Membership within 5 days to keep ticking.',
          '/you/membership', 'renew-link:' || r.id || ':' || (r.current_period_end at time zone 'Africa/Lagos')::date, true);
      end if;
$n$);
select pg_temp.patch('private.trial_payments()'::regprocedure,
$o$     where x.status = 'past_due' and x.grace_ends_at > v_now and x.grace_ends_at <= v_now + interval '14 hours'$o$,
$n$     where x.status = 'past_due' and x.refunded_kobo is null and x.grace_ends_at > v_now and x.grace_ends_at <= v_now + interval '14 hours'$n$);
drop function pg_temp.patch(regprocedure, text, text);
