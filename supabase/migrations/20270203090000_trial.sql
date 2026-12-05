-- PAY-07 (07 C19, C20; DEC-20): the free trial and the price come from Space settings.
-- WMT: 10 days free from the first check-in, no card to start; asked to pay from day 8; the first
-- charge is when the member pays, and the membership renews on that date each month (PAY-03 already
-- starts the paid month on the payment date).
--
-- 1. A member's first live tick starts the trial: a 'trialing' subscription that ends at the lock
--    of the trial's last day. Migrated members (MG-01) and history never start one.
-- 2. From day 8 (the last 3 days of the trial) the member is asked to pay: a notification once,
--    and the Today card (in the app).
-- 3. A trial that ends unpaid gets the same 5 days' grace as a missed renewal (DEC-20); after it,
--    block_lapsed_memberships blocks ticking (DEC-21), as for any unpaid fee.
-- 4. Changing the fee or trial in Space settings makes a new plan for new members; members already
--    on a plan keep it (no price change mid-membership without a person deciding it).

-- 4. The plan follows Space settings -----------------------------------------------------------------
create function private.plan_from_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.membership_fee_kobo is distinct from old.membership_fee_kobo or new.trial_days is distinct from old.trial_days then
    update public.member_plans set active = false where space_id = new.space_id and active;
    insert into public.member_plans (space_id, name, amount_kobo, interval_months, trial_days)
    select new.space_id, coalesce((select name from public.member_plans where space_id = new.space_id order by created_at desc limit 1),
                                  'Membership'),
           new.membership_fee_kobo, 1, new.trial_days;
  end if;
  return new;
end;
$$;
create trigger space_settings_plan after update of membership_fee_kobo, trial_days on public.space_settings
  for each row execute function private.plan_from_settings();

-- 1. The first live tick starts the trial ------------------------------------------------------------
create function private.start_trial()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan public.member_plans;
  v_today date;
begin
  if not new.done then return new; end if;
  -- Already has (or had) a membership of any kind: nothing to start.
  if exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.owner_id) then return new; end if;
  -- Members only: the Space's owner and admins run it (asked on #27).
  if not exists (select 1 from public.memberships where space_id = new.space_id and user_id = new.owner_id
                    and status = 'active' and role = 'member') then
    return new;
  end if;
  -- Moved from the old app (MG-01): their membership comes with them, never a new trial.
  if exists (select 1 from migration.id_map where old_table = 'users' and new_id = new.owner_id) then return new; end if;
  -- A live tick (today or yesterday's open day), not history.
  v_today := private.member_date(new.space_id, new.owner_id);
  if new.day < v_today - 1 then return new; end if;
  select * into v_plan from public.member_plans where space_id = new.space_id and active order by created_at desc limit 1;
  if v_plan.id is null or v_plan.amount_kobo = 0 or v_plan.trial_days = 0 then return new; end if;

  insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
  values (new.space_id, new.owner_id, v_plan.id, 'trialing',
          private.lock_at(new.space_id, new.owner_id, new.day + v_plan.trial_days - 1));
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (new.space_id, new.owner_id, 'subscription.trial_started', 'profiles', new.owner_id,
          jsonb_build_object('first_day', new.day, 'trial_days', v_plan.trial_days));
  return new;
end;
$$;
create trigger task_days_start_trial after insert or update of done on public.task_days
  for each row execute function private.start_trial();

-- 2 and 3. Asked to pay from day 8; an unpaid trial gets 5 days' grace -------------------------------
create function private.trial_payments()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  s record;
  v_now timestamptz := private.rules_now();
  v_count integer := 0;
  v_fee text;
  v_end text;
begin
  for s in
    select x.*, p.amount_kobo, private.member_time_zone(x.space_id, x.user_id) as tz
      from public.subscriptions x
      join public.member_plans p on p.id = x.plan_id
     where x.status = 'trialing' and x.trial_ends_at is not null and x.trial_ends_at - interval '3 days' <= v_now
     for update of x
  loop
    v_fee := '₦' || to_char(s.amount_kobo / 100, 'FM999,999,990');
    v_end := to_char(s.trial_ends_at at time zone s.tz, 'FMDay FMDD FMMonth');
    if s.trial_ends_at > v_now then
      perform private.queue_notification(s.space_id, s.user_id, 'system', 'Your free trial ends ' || v_end,
        'Pay ' || v_fee || ' from Membership to keep going. Your membership then renews on the day you pay.',
        '/you/membership', 'trial-pay:' || s.id, false);
    else
      update public.subscriptions
         set status = 'past_due', grace_ends_at = s.trial_ends_at + interval '5 days', next_charge_at = null
       where id = s.id;
      perform private.queue_notification(s.space_id, s.user_id, 'system', 'Your free trial has ended',
        'Pay ' || v_fee || ' from Membership within 5 days to keep ticking.', '/you/membership', 'trial-ended:' || s.id, true);
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (s.space_id, null, 'subscription.trial_ended', 'subscriptions', s.id,
              jsonb_build_object('grace_ends_at', s.trial_ends_at + interval '5 days'));
      v_count := v_count + 1;
    end if;
  end loop;
  return v_count;
end;
$$;

revoke execute on function private.plan_from_settings(), private.start_trial(), private.trial_payments()
  from public, anon, authenticated;

select cron.schedule('wmt-trial-payments', '10 * * * *', 'select private.trial_payments()');
