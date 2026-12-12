-- PAY-07: put the named synthetic fixture on day 8 of its existing 10-day trial.
-- The app already derives the Pay prompt from the end timestamp; do not trigger a
-- payment, invoke the trial cron, send a notice, or change any live member's trial.
\set ON_ERROR_STOP on
begin;
select set_config('wmt.staging_first_name', :'first_name', true) as _test_name \gset
do $$
declare
  v_name text := btrim(current_setting('wmt.staging_first_name'));
  v_user uuid;
  v_space uuid;
  v_subscription uuid;
  v_plan_days integer;
  v_fee bigint;
  v_today date;
  v_end timestamptz;
begin
  if v_name = '' then raise exception 'Enter a synthetic member first name'; end if;
  select m.user_id, m.space_id into strict v_user, v_space
    from public.memberships m join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
    join public.profiles p on p.id = m.user_id join auth.users u on u.id = p.id
    where m.status = 'active' and m.role = 'member' and lower(p.first_name) = lower(v_name)
      and lower(u.email) ~ '^(qa-e2e(\+pr[0-9]+)?|wmt-staging-[a-z0-9-]+)@example\.test$';
  select s.id, pl.trial_days, pl.amount_kobo into v_subscription, v_plan_days, v_fee
    from public.subscriptions s join public.member_plans pl on pl.id = s.plan_id
    where s.space_id = v_space and s.user_id = v_user and s.status = 'trialing'
      and s.trial_ends_at > private.rules_now() and s.payment_method_id is null
      and s.next_charge_at is null and not s.cancel_at_period_end
    for update of s;
  if v_subscription is null or v_plan_days is distinct from 10 or v_fee <= 0 then
    raise exception 'Use an existing active 10-day trial fixture on the paid plan, without a saved card or scheduled charge';
  end if;
  if exists (select 1 from public.payments where space_id = v_space and user_id = v_user and status = 'pending') then
    raise exception 'The fixture already has a pending payment';
  end if;

  v_today := private.member_date(v_space, v_user);
  v_end := private.lock_at(v_space, v_user, v_today + (v_plan_days - 8));
  -- The Today UI uses a fixed 72-hour window. Refuse timezone/lock configurations that would
  -- not show the expected prompt, rather than silently changing a fixture to a different day.
  if v_end <= private.rules_now() or v_end - interval '72 hours' > private.rules_now() then
    raise exception 'Local trial day 8 is not inside the UI prompt window at this time';
  end if;
  update public.subscriptions set trial_ends_at = v_end where id = v_subscription;
  if not found then raise exception 'No subscription was changed'; end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (v_space, null, 'staging_tools.trial_day_eight','subscriptions',v_subscription,
      jsonb_build_object('staging_only',true,'trial_day',8,'trial_ends_at',v_end));
  raise notice 'Day 8 active: trial ends at %, and Today Pay prompt should be visible', v_end;
end $$;
commit;
