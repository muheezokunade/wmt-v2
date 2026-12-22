-- FREE-DAYS (Muheez, 22 Dec): someone who pays during the free trial keeps the free days they have left. The first paid
-- month starts when the trial would have ended, not on the day they pay, and the next charge follows from that.
--
-- Until now the first payment replaced the trial: paying on day 1 of 10 lost 9 free days.
--   * apply_payment_success and admin_mark_membership_paid start the first period at the end of the trial.
--     The invoice records that period.
--   * A refund during the free days takes back exactly what was bought: they are in their trial again, to the same day.
--   * Leaving during the free days has no early-exit charge, paid or not: DEC-23 and the Terms charge for leaving after
--     the trial. Without this, keeping the free days would make leaving early cost more. Access runs to the end of
--     what they paid for.
--   * The reminder near the end of a trial no longer says the membership renews on the day they pay.
-- Nothing changes for a payment already made, and no row is changed here.

-- When the free days end, for a subscription that hasn't been paid for yet (paying clears trial_ends_at). Not only while
-- it's trialing: a payment made on the last day can be confirmed after the trial has closed. While a Space is paused (MT-05) the date is parked far
-- ahead, and this gives the real one; opening the Space then moves the paid period on, as it does for everyone.
create function private.trial_end(s public.subscriptions)
returns timestamptz
language sql
stable
set search_path = ''
as $$ select private.unpark(s.trial_ends_at, interval '0') $$;

revoke execute on function private.trial_end(public.subscriptions) from public, anon, authenticated;

-- Kept when someone pays during the free days, because paying ends the trial. Null for everyone else.
alter table public.subscriptions add column free_until timestamptz;
comment on column public.subscriptions.free_until is 'FREE-DAYS: paid during the free trial, whose days run to here; the first paid month starts then.';

-- The Supabase CLI runs every update in one session, so a helper left by an earlier one is still here: clear it before and after.
drop function if exists pg_temp.patch(regprocedure, text, text);
drop function if exists pg_temp.patch(regprocedure, text, text, integer);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) <> length(p_old) then
    raise exception 'FREE-DAYS: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $$;

select pg_temp.patch('public.apply_payment_success(text, jsonb)',
  'v_start := greatest(v_paid_at, coalesce(v_sub.current_period_end, v_paid_at));',
  'v_start := greatest(v_paid_at, v_sub.current_period_end, private.trial_end(v_sub));   -- FREE-DAYS');
select pg_temp.patch('public.apply_payment_success(text, jsonb)',
  'grace_ends_at = null, trial_ends_at = null,',
  'grace_ends_at = null, trial_ends_at = null, free_until = case when private.trial_end(v_sub) > v_paid_at then v_start else free_until end,');
select pg_temp.patch('public.admin_mark_membership_paid(uuid, uuid, text, bigint)',
  'v_start := greatest(v_now, coalesce(v_sub.current_period_end, v_now));',
  'v_start := greatest(v_now, v_sub.current_period_end, private.trial_end(v_sub));   -- FREE-DAYS');
select pg_temp.patch('public.admin_mark_membership_paid(uuid, uuid, text, bigint)',
  'grace_ends_at = null, trial_ends_at = null,',
  'grace_ends_at = null, trial_ends_at = null, free_until = case when private.trial_end(v_sub) > v_now then v_start else free_until end,');
select pg_temp.patch('public.platform_open_space(uuid, text)',
  'current_period_end = current_period_end + v_closed',
  'current_period_end = current_period_end + v_closed, free_until = free_until + v_closed');
select pg_temp.patch('private.exit_quote(uuid, uuid)',
  'v_days := case when v_trial then 0',
  'v_days := case when v_trial or coalesce(s.free_until > v_now, false) then 0   -- FREE-DAYS
                 ');
select pg_temp.patch('private.exit_quote(uuid, uuid)',
  $o$'in_trial', v_trial,$o$,
  $n$'in_trial', v_trial or coalesce(s.free_until > v_now, false),$n$);
select pg_temp.patch('private.trial_payments()',
  'Your membership then renews on the day you pay.',
  'You keep your free days: your paid month starts when they end.');

-- A trigger, so it holds however apply_payment_reversal works out the period: taking back the only paid period, while the
-- free days before it are still running, leaves the trial as it was.
create function private.refund_returns_trial()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.free_until > private.rules_now() and new.current_period_end <= old.free_until then
    new.status := 'trialing';
    new.trial_ends_at := old.free_until;
    new.free_until := null;
    new.current_period_start := null;
    new.current_period_end := null;
    new.next_charge_at := null;
    new.grace_ends_at := null;
  end if;
  return new;
end;
$$;
revoke execute on function private.refund_returns_trial() from public, anon, authenticated;
create trigger refund_returns_trial before update of current_period_end on public.subscriptions
  for each row when (old.status = 'active' and old.free_until is not null and new.current_period_end < old.current_period_end) execute function private.refund_returns_trial();

drop function if exists pg_temp.patch(regprocedure, text, text);
