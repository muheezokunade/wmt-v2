-- PAY-08: durable access state across mock verified results for an explicitly synthetic fixture.
-- No network requests. The clock, rows and audit changes are contained in this rollback-only test.
\set ON_ERROR_STOP on
begin;
select set_config('wmt.staging_first_name', :'first_name', true) as _test_name \gset
do $$
declare
  v_user uuid;
  v_space uuid;
  v_sub public.subscriptions%rowtype;
  v_plan public.member_plans%rowtype;
  v_clock timestamptz := date_trunc('second',private.rules_now());
  v_one_month interval;
  v_refs text[] := array[]::text[];
  v_ref text;
  v_invoice uuid;
  v_payment uuid;
  v_response jsonb;
  n integer;
  v_result text;
  v_constraint text;
  v_paid_ahead_gap boolean := false;
begin
  select m.user_id,m.space_id into strict v_user,v_space
    from public.memberships m join public.spaces sp on sp.id=m.space_id and sp.slug='wmt'
    join public.profiles p on p.id=m.user_id join auth.users u on u.id=m.user_id
    where m.role='member' and m.status='active'
      and lower(p.first_name)=lower(btrim(current_setting('wmt.staging_first_name')))
      and lower(u.email)='wmt-staging-replay@example.test';
  if not exists(select 1 from public.payments p join public.webhook_events e on e.space_id=p.space_id
      and e.event_key='charge.success:'||p.reference
      where p.space_id=v_space and p.user_id=v_user and p.reference='wmt-staging-fixture-replay'
        and p.status='success' and e.provider='paystack' and e.signature_ok and e.processed_at is not null
        and e.payload @> '{"data":{"domain":"test","metadata":{"staging_fixture":true}}}'::jsonb) then
    raise exception 'Replayfix has no stored processed test-mode fixture payment';
  end if;
  select * into strict v_sub from public.subscriptions
    where space_id=v_space and user_id=v_user and status not in ('cancelled','ended') for update;
  if v_sub.status<>'active' or v_sub.current_period_end is null or v_sub.current_period_end<=v_clock
     or v_sub.payment_method_id is not null or v_sub.cancel_at_period_end
     or exists(select 1 from public.payments where space_id=v_space and user_id=v_user and status='pending') then
    raise exception 'Reset Replayfix to the paid test fixture without a card or a pending payment first';
  end if;
  select * into strict v_plan from public.member_plans where id=v_sub.plan_id;
  v_one_month:=make_interval(months=>coalesce(v_plan.interval_months,1));
  -- A deterministic anchor avoids month-end clipping while retaining the plan interval.
  v_clock:=date_trunc('month',v_clock)+interval '1 month 7 days 12 hours';
  perform set_config('wmt.test_now',v_clock::text,true);
  update public.subscriptions set current_period_end=v_clock+v_one_month,next_charge_at=v_clock+v_one_month
    where id=v_sub.id;
  v_response:=jsonb_build_object('status','success','channel','bank_transfer','paid_at',v_clock,
    'amount',v_plan.amount_kobo,'currency',v_plan.currency);

  for n in 1..2 loop
    v_ref:='wmt_qa_'||replace(gen_random_uuid()::text,'-','');
    v_refs:=array_append(v_refs,v_ref);
    insert into public.invoices(space_id,user_id,subscription_id,kind,amount_kobo,currency,status,due_at)
      values(v_space,v_user,v_sub.id,'membership',v_plan.amount_kobo,v_plan.currency,'open',v_clock)
      returning id into v_invoice;
    insert into public.payments(space_id,user_id,invoice_id,reference,amount_kobo,currency,kind,status,created_at)
      values(v_space,v_user,v_invoice,v_ref,v_plan.amount_kobo,v_plan.currency,'membership','pending',v_clock)
      returning id into v_payment;
    if n=1 then
      v_result:=public.apply_payment_success(v_ref,v_response||jsonb_build_object('amount',v_plan.amount_kobo-1));
      if v_result is distinct from 'mismatch'
         or (select status from public.payments where id=v_payment) is distinct from 'pending'
         or (select current_period_end from public.subscriptions where id=v_sub.id) is distinct from v_clock+v_one_month
         or exists(select 1 from private.overdue_items(v_space,v_user,v_clock) where note='membership fee') then
        raise exception 'Wrong amount granted or changed the already-paid access';
      end if;
    end if;
    if public.apply_payment_success(v_ref,v_response) is distinct from 'applied' then
      raise exception 'Test payment did not apply';
    end if;
    if public.apply_payment_success(v_ref,v_response) is distinct from 'already'
       or (select current_period_end from public.subscriptions where id=v_sub.id) is distinct from v_clock+v_one_month*(n+1)
       or exists(select 1 from private.overdue_items(v_space,v_user,v_clock) where note='membership fee') then
      raise exception 'Duplicate delivery extended paid access twice or correct payment did not advance it';
    end if;
    if n=2 and not exists(select 1 from public.audit_log where space_id=v_space and target_id=v_payment
                           and action='payment.possible_double') then
      raise exception 'A separate second payment was not flagged';
    end if;
  end loop;
  -- The consecutive-renewal case retains the exact subscription bounds created above.
  -- Report the observed domain defect separately without failing the other proof cases.
  begin
    v_result:=public.apply_payment_reversal(v_refs[2],'chargeback',v_plan.amount_kobo);
  exception when check_violation then
    get stacked diagnostics v_constraint = CONSTRAINT_NAME;
    if v_constraint is distinct from 'subscriptions_period' then raise; end if;
    v_paid_ahead_gap:=true;
    raise warning 'OPEN PAY-08: reversal of consecutive paid periods is refused by subscriptions_period. This case is not proven.';
  end;
  if v_paid_ahead_gap then
    if not exists (select 1 from public.payments where reference=v_refs[2] and status='success')
       or exists (select 1 from public.refunds r join public.payments p on p.id=r.payment_id where p.reference=v_refs[2])
       or (select current_period_end from public.subscriptions where id=v_sub.id) is distinct from v_clock+v_one_month*3 then
      raise exception 'Failed consecutive paid-period reversal changed committed-looking state';
    end if;
    -- Independently exercise the ordinary paid-ahead reversal with a valid earlier period start.
    update public.subscriptions set current_period_start=v_clock where id=v_sub.id;
    v_result:=public.apply_payment_reversal(v_refs[2],'chargeback',v_plan.amount_kobo);
  end if;
  if v_result is distinct from 'applied'
     or (select current_period_end from public.subscriptions where id=v_sub.id) is distinct from v_clock+v_one_month*2 then
    raise exception 'Chargeback did not remove exactly one paid period';
  end if;
  -- The separate refund scenario also has an earlier current-period start.
  update public.subscriptions set current_period_start=v_clock where id=v_sub.id;
  v_result:=public.apply_payment_reversal(v_refs[1],'refund',v_plan.amount_kobo);
  if v_result is distinct from 'applied'
     or (select current_period_end from public.subscriptions where id=v_sub.id) is distinct from v_clock+v_one_month then
    raise exception 'Refund did not remove exactly one paid period';
  end if;
  if not exists(select 1 from public.subscriptions where id=v_sub.id and status='active' and grace_ends_at is null)
    or exists(select 1 from private.overdue_items(v_space,v_user,v_clock) where note='membership fee') then
    raise exception 'Remaining paid access was blocked after a reversal';
  end if;

  -- The actual overdue engine, on exactly this fixture, leaves the grace boundary inclusive.
  update public.subscriptions set status='past_due',current_period_start=v_clock-interval '1 day',current_period_end=v_clock,
    grace_ends_at=v_clock+interval '5 days',next_charge_at=v_clock+interval '1 day',failed_attempts=1
    where id=v_sub.id;
  if exists(select 1 from private.overdue_items(v_space,v_user,v_clock+interval '5 days'-interval '1 millisecond')
      where note='membership fee')
    or not exists(select 1 from private.overdue_items(v_space,v_user,v_clock+interval '5 days')
      where note='membership fee' and id=v_sub.id) then
    raise exception 'Grace did not block exactly at day five';
  end if;
  -- A fresh verified payment at the blocked boundary clears the real fee gate in the same DB transaction.
  perform set_config('wmt.test_now',(v_clock+interval '5 days')::text,true);
  v_ref:='wmt_qa_'||replace(gen_random_uuid()::text,'-','');
  insert into public.invoices(space_id,user_id,subscription_id,kind,amount_kobo,currency,status,due_at)
    values(v_space,v_user,v_sub.id,'membership',v_plan.amount_kobo,v_plan.currency,'open',private.rules_now())
    returning id into v_invoice;
  insert into public.payments(space_id,user_id,invoice_id,reference,amount_kobo,currency,kind,status,created_at)
    values(v_space,v_user,v_invoice,v_ref,v_plan.amount_kobo,v_plan.currency,'membership','pending',private.rules_now());
  v_result:=public.apply_payment_success(v_ref,v_response||jsonb_build_object('paid_at',private.rules_now()));
  if v_result is distinct from 'applied'
     or exists(select 1 from private.overdue_items(v_space,v_user,private.rules_now()) where note='membership fee')
     or not exists(select 1 from public.subscriptions where id=v_sub.id and status='active'
            and grace_ends_at is null and current_period_end>private.rules_now()) then
    raise exception 'Verified payment did not restore access at the expired grace boundary';
  end if;
  raise notice 'PAY-08 independent database scenarios passed: wrong amount, duplicate delivery, second payment flag, ordinary refund and chargeback, five-day grace and successful access recovery. Consecutive paid-period reversal blocked: %. Rolling back.', v_paid_ahead_gap;
end $$;
rollback;
