-- PAY-04/PAY-08: run the normal decline transitions against one named synthetic fixture.
-- No Paystack call, saved card, batch claim, scheduler run, or outbound member notice.
-- The day-1/3 transitions use the session-local rules clock; no other session sees it.
\set ON_ERROR_STOP on
begin;
select set_config('wmt.staging_first_name', :'first_name', true) as _test_name \gset
do $$
declare
  v_name text := btrim(current_setting('wmt.staging_first_name'));
  v_count integer;
  v_user uuid;
  v_space uuid;
  v_sub public.subscriptions;
  v_today date;
  v_day date;
  v_grace timestamptz;
  v_due timestamptz;
  v_asof timestamptz;
  v_day_no integer;
  v_inv uuid;
  v_ref text;
  v_plan public.member_plans;
  v_status public.day_status;
begin
  if v_name = '' then raise exception 'Enter the first name of a synthetic staging member'; end if;
  select count(*) into v_count
    from public.memberships m join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
    join public.profiles p on p.id = m.user_id join auth.users u on u.id = p.id
    where m.status = 'active' and m.role = 'member' and lower(p.first_name) = lower(v_name)
      and lower(u.email) ~ '^(qa-e2e(\+pr[0-9]+)?|wmt-staging-[a-z0-9-]+)@example\.test$';
  if v_count <> 1 then raise exception 'Expected exactly one matching synthetic WMT member, found %', v_count; end if;
  select m.user_id, m.space_id into strict v_user, v_space
    from public.memberships m join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
    join public.profiles p on p.id = m.user_id join auth.users u on u.id = p.id
    where m.status = 'active' and m.role = 'member' and lower(p.first_name) = lower(v_name)
      and lower(u.email) ~ '^(qa-e2e(\+pr[0-9]+)?|wmt-staging-[a-z0-9-]+)@example\.test$';
  select * into strict v_sub from public.subscriptions
    where space_id = v_space and user_id = v_user for update;
  if v_sub.status not in ('active', 'past_due', 'trialing') or v_sub.cancel_at_period_end
     or v_sub.payment_method_id is not null then
    raise exception 'Use an active, trialing or past-due synthetic subscription without a saved card';
  end if;
  if exists (select 1 from public.payments where space_id = v_space and user_id = v_user and status = 'pending') then
    raise exception 'The fixture already has a pending payment';
  end if;
  select * into strict v_plan from public.member_plans where id = v_sub.plan_id;
  if v_plan.amount_kobo <= 0 then raise exception 'Use a fixture on a paid membership plan'; end if;
  v_today := private.member_date(v_space, v_user);
  v_day := v_today - 1;
  v_grace := private.lock_at(v_space, v_user, v_day) - interval '1 second';
  v_due := v_grace - interval '5 days';

  -- Reclosing the day could settle a buddy ledger or penalty: refuse any linked buddy.
  if exists (select 1 from public.buddy_pairs where space_id = v_space and v_user in (member_a, member_b)
      and started_on <= v_day and (ended_on is null or v_day < ended_on)) then
    raise exception 'Use an unpaired synthetic fixture; no change was made';
  end if;

  -- Simulate a prior failed scheduled charge without enqueuing the first-failure notice.
  -- Normal failed attempts 2 and 3 then go through the exact Worker RPC, with no card.
  update public.subscriptions set status = 'past_due', failed_attempts = 1,
    grace_ends_at = v_grace, next_charge_at = v_due + interval '1 day'
    where id = v_sub.id;
  foreach v_day_no in array array[1,3] loop
    v_asof := v_due + make_interval(days => v_day_no);
    perform set_config('wmt.test_now', v_asof::text, true);
    if not exists (select 1 from public.subscriptions where id = v_sub.id and next_charge_at = v_asof) then
      raise exception 'Retry day % did not match the scheduled date', v_day_no;
    end if;
    v_ref := 'wmt_r' || replace(gen_random_uuid()::text, '-', '');
    insert into public.invoices (space_id, user_id, subscription_id, kind, amount_kobo, currency, status, due_at)
      values (v_space, v_user, v_sub.id, 'membership', v_plan.amount_kobo, v_plan.currency, 'open', v_asof)
      returning id into v_inv;
    insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, kind, status, created_at)
      values (v_space, v_user, v_inv, v_ref, v_plan.amount_kobo, v_plan.currency, 'membership', 'pending', v_asof);
    perform public.renewal_failed(v_ref, case when v_day_no = 1 then 'Declined (staging QA)'
        else 'needs_member: Your bank asked for a one-time code (staging QA)' end);
    if not exists (
      select 1 from public.subscriptions where id = v_sub.id and status = 'past_due'
        and grace_ends_at = v_grace and failed_attempts = case when v_day_no = 1 then 2 else 3 end
        and next_charge_at is not distinct from (case when v_day_no = 1 then v_due + interval '3 days' else null::timestamptz end)
    ) or not exists (select 1 from public.payments where reference = v_ref and status = 'failed') then
      raise exception 'Unexpected renewal transition at retry day %', v_day_no;
    end if;
    raise notice 'Day %: stage passed (past due; %)', v_day_no,
      case when v_day_no = 1 then 'next retry on day 3' else 'no automatic retry remains' end;
  end loop;
  -- The same narrowly scoped status transition as the cron. Never call the global cron.
  perform set_config('wmt.test_now', private.lock_at(v_space, v_user, v_day)::text, true);
  update public.subscriptions set status = 'blocked' where id = v_sub.id and status = 'past_due'
    and grace_ends_at <= private.rules_now();
  if not found or not exists (
    select 1 from private.overdue_items(v_space, v_user, private.rules_now()) item
      where item.id = v_sub.id and item.note = 'membership fee'
  ) then raise exception 'Day 5 did not block ticking'; end if;
  v_status := private.close_member_day(v_space, v_user, v_day);
  if v_status is distinct from 'missed' or not exists (
    select 1 from public.day_results where space_id = v_space and user_id = v_user and day = v_day and blocked
  ) then
    raise exception 'Day 5 failed to close as blocked and missed; choose an unpaired fixture with a normal, not already missed, previous day';
  end if;
  raise notice 'Day 5: ticking blocked and % recorded as a missed day', v_day;
end $$;
commit;
