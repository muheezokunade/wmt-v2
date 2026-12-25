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
--   * Paying before the first check-in keeps them too (Claude 6's find, 23 Dec: all 10 were lost). They count from the
--     day of paying, and a later first check-in moves them and the paid month on, up to the end of that month.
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

alter table public.subscriptions add column free_waits boolean not null default false;
comment on column public.subscriptions.free_waits is 'FREE-DAYS: paid before the first check-in, so the free days still wait for it.';

-- When a newcomer's free days would end if they started today. Null for anyone who doesn't get them: the same people as
-- private.start_trial, which starts them at the first check-in.
create function private.newcomer_free_until(p_space uuid, p_user uuid)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_plan public.member_plans;
begin
  if exists (select 1 from public.subscriptions where space_id = p_space and user_id = p_user)
     or exists (select 1 from migration.id_map where old_table = 'users' and new_id = p_user)
     or not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active' and role = 'member') then
    return null;
  end if;
  select * into v_plan from public.member_plans where space_id = p_space and active order by created_at desc limit 1;
  if v_plan.id is null or v_plan.amount_kobo = 0 or v_plan.trial_days = 0 then return null; end if;
  return private.lock_at(p_space, p_user, private.member_date(p_space, p_user) + v_plan.trial_days - 1);
end;
$$;

-- The first check-in of someone who paid before it: their free days start now.
create function private.start_kept_free_days(p_space uuid, p_user uuid, p_day date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub public.subscriptions;
  v_days integer;
  v_was timestamptz;
  v_more interval;
begin
  if p_day < private.member_date(p_space, p_user) - 1 then return; end if;
  select * into v_sub from public.subscriptions where space_id = p_space and user_id = p_user and free_waits and status not in ('cancelled', 'ended') for update;
  if v_sub.id is null then return; end if;
  select trial_days into v_days from public.member_plans where space_id = p_space and active order by created_at desc limit 1;
  -- Refunded, with nothing paid now: an ordinary free trial from this check-in, however late it comes, even if the days
  -- ran out by the calendar meanwhile and the membership was blocked.
  if v_days > 0 and not exists (select 1 from public.payments p join public.invoices i on i.id = p.invoice_id
                                 where i.subscription_id = v_sub.id and p.status = 'success') then
    update public.subscriptions
       set status = 'trialing', trial_ends_at = private.lock_at(p_space, p_user, p_day + v_days - 1), free_waits = false, free_until = null,
           current_period_start = null, current_period_end = null, next_charge_at = null, grace_ends_at = null
     where id = v_sub.id;
    return;
  end if;
  v_was := coalesce(v_sub.free_until, private.trial_end(v_sub));
  v_more := private.lock_at(p_space, p_user, p_day + v_days - 1) - v_was;
  -- As long as nothing after their first paid month has started. Past that, the dates stay.
  if v_more > interval '0' and coalesce(v_sub.current_period_end, v_was) > private.rules_now()
     and (coalesce(v_sub.current_period_start, v_was) <= v_was or v_sub.current_period_start > private.rules_now()) then
    update public.subscriptions
       set free_waits = false, free_until = free_until + v_more, trial_ends_at = trial_ends_at + v_more,
           current_period_start = current_period_start + v_more, current_period_end = current_period_end + v_more,
           next_charge_at = next_charge_at + v_more
     where id = v_sub.id;
    update public.invoices set period_start = period_start + v_more, period_end = period_end + v_more
     where subscription_id = v_sub.id and period_start >= v_was;
  else
    update public.subscriptions set free_waits = false where id = v_sub.id;
  end if;
end;
$$;

-- For Membership, before they pay: when their free days would end if they started today, or null.
create function public.my_free_days(p_space uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$ select private.newcomer_free_until(p_space, private.current_user_id()) $$;
revoke execute on function private.newcomer_free_until(uuid, uuid), private.start_kept_free_days(uuid, uuid, date), public.my_free_days(uuid) from public, anon, authenticated;
grant execute on function public.my_free_days(uuid) to authenticated;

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
select pg_temp.patch('public.apply_payment_success(text, jsonb)',
  $o$insert into public.subscriptions (space_id, user_id, plan_id, status) values (p.space_id, p.user_id, v_plan.id, 'active')$o$,
  $n$insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at, free_waits)
        select p.space_id, p.user_id, v_plan.id, 'active', f, f is not null from private.newcomer_free_until(p.space_id, p.user_id) f$n$);
select pg_temp.patch('public.admin_mark_membership_paid(uuid, uuid, text, bigint)',
  $o$insert into public.subscriptions (space_id, user_id, plan_id, status)
    values (p_space, p_user, v_plan.id, 'active')$o$,
  $n$insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at, free_waits)
    select p_space, p_user, v_plan.id, 'active', f, f is not null from private.newcomer_free_until(p_space, p_user) f$n$);
select pg_temp.patch('private.start_trial()',
  $o$if exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.owner_id) then return new; end if;$o$,
  $n$if exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.owner_id) then
    if exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.owner_id and free_waits) then
      perform private.start_kept_free_days(new.space_id, new.owner_id, new.day);   -- FREE-DAYS
    end if;
    return new;
  end if;$n$);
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
