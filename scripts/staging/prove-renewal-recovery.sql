-- PAY-04: real decline and verified-payment database paths, with mock gateway data.
-- Only the named synthetic no-card fixture is touched, and everything rolls back.
\set ON_ERROR_STOP on
begin;
select set_config('wmt.staging_first_name', :'first_name', true) as _test_name \gset
do $$
declare
  v_user uuid;
  v_space uuid;
  v_sub public.subscriptions%rowtype;
  v_plan public.member_plans%rowtype;
  v_ref text;
  v_invoice uuid;
  v_click integer;
  v_due timestamptz := date_trunc('second',private.rules_now()) - interval '3 days';
  v_at timestamptz;
  v_paid_until timestamptz;
begin
  select m.user_id,m.space_id into strict v_user,v_space
    from public.memberships m join public.spaces sp on sp.id=m.space_id and sp.slug='wmt'
    join public.profiles p on p.id=m.user_id join auth.users u on u.id=m.user_id
    where m.role='member' and m.status='active' and
      lower(p.first_name)=lower(btrim(current_setting('wmt.staging_first_name')))
      and lower(u.email)='wmt-staging-renew@example.test';
  select * into strict v_sub from public.subscriptions
    where space_id=v_space and user_id=v_user and status not in ('cancelled','ended') for update;
  if v_sub.status <> 'active' or v_sub.payment_method_id is not null or v_sub.cancel_at_period_end
    or exists(select 1 from public.payments where space_id=v_space and user_id=v_user and status='pending') then
    raise exception 'Reset Renewfix to its active no-card state first';
  end if;
  select * into strict v_plan from public.member_plans where id=v_sub.plan_id;

  -- The original failure already happened in this scenario. Start on retry day 1 and
  -- set attempt=1 so renewal_missed never queues a first-failure notification.
  update public.subscriptions set status='past_due',current_period_end=v_due,
    grace_ends_at=v_due+interval '5 days',next_charge_at=v_due+interval '1 day',failed_attempts=1
    where id=v_sub.id;
  for v_click in 1..2 loop
    v_at := v_due + make_interval(days => case v_click when 1 then 1 else 3 end);
    perform set_config('wmt.test_now',v_at::text,true);
    if not exists(select 1 from public.subscriptions where id=v_sub.id and next_charge_at=v_at) then
      raise exception 'Synthetic retry was not due at the intended time';
    end if;
    v_ref := 'wmt_qa_' || replace(gen_random_uuid()::text,'-','');
    insert into public.invoices(space_id,user_id,subscription_id,kind,amount_kobo,currency,status,due_at)
      values(v_space,v_user,v_sub.id,'membership',v_plan.amount_kobo,v_plan.currency,'open',v_at)
      returning id into v_invoice;
    insert into public.payments(space_id,user_id,invoice_id,reference,amount_kobo,currency,kind,status,created_at)
      values(v_space,v_user,v_invoice,v_ref,v_plan.amount_kobo,v_plan.currency,'membership','pending',v_at);
    if v_click=1 then
      perform public.renewal_failed(v_ref,'Synthetic decline (no processor call)');
      if not exists(select 1 from public.subscriptions where id=v_sub.id and status='past_due'
           and failed_attempts=2 and next_charge_at=v_due+interval '3 days'
           and grace_ends_at=v_due+interval '5 days')
        or not exists(select 1 from public.payments where reference=v_ref and status='failed') then
        raise exception 'Day 1 decline did not preserve grace and schedule day 3';
      end if;
    else
      v_paid_until := v_at + make_interval(months=>coalesce(v_plan.interval_months,1));
      if public.apply_payment_success(v_ref,jsonb_build_object('status','success','amount',v_plan.amount_kobo,
        'currency',v_plan.currency,'paid_at',v_at,'channel','bank_transfer')) is distinct from 'applied' then
        raise exception 'Day 3 synthetic success was not applied';
      end if;
      if not exists (select 1 from public.subscriptions where id=v_sub.id and status='active' and grace_ends_at is null
          and failed_attempts=0 and current_period_end=v_paid_until and next_charge_at=v_paid_until)
        or not exists(select 1 from public.payments where reference=v_ref and status='success') then
        raise exception 'Day 3 success did not reactivate the subscription and advance paid-through';
      end if;
    end if;
  end loop;
  raise notice 'Renewal recovery proved: day 1 declined, day 3 succeeded, past due cleared, paid-through advanced. Rolling back.';
end $$;
rollback;
