-- A-03: prove the refund state and audit entry for the stored synthetic payment.
-- Never calls Paystack, sends notices, or persists changes.
\set ON_ERROR_STOP on
begin;
select set_config('wmt.staging_first_name', :'first_name', true) as _test_name \gset
do $$
declare
  v_name text := btrim(current_setting('wmt.staging_first_name'));
  v_user uuid;
  v_space uuid;
  v_payment public.payments%rowtype;
  v_subscription public.subscriptions%rowtype;
  v_now timestamptz := private.rules_now();
  v_refunds bigint;
  v_audit bigint;
begin
  select m.user_id,m.space_id into strict v_user,v_space
    from public.memberships m
    join public.spaces sp on sp.id=m.space_id and sp.slug='wmt'
    join public.profiles p on p.id=m.user_id
    join auth.users u on u.id=m.user_id
    where m.role='member' and m.status='active' and lower(p.first_name)=lower(v_name)
      and lower(u.email)='wmt-staging-replay@example.test';

  select * into strict v_payment from public.payments
    where space_id=v_space and user_id=v_user and reference='wmt-staging-fixture-replay'
      and kind='membership' and status='success' and currency='NGN' and amount_kobo>0 for update;
  if not exists(select 1 from public.webhook_events e
      where e.space_id=v_space and e.provider='paystack'
        and e.event_key='charge.success:'||v_payment.reference and e.signature_ok
        and e.processed_at is not null and e.result='applied'
        and e.payload @> '{"data":{"domain":"test","metadata":{"staging_fixture":true}}}'::jsonb) then
    raise exception 'The payment is not backed by the processed synthetic test-mode fixture';
  end if;
  select * into strict v_subscription from public.subscriptions
    where space_id=v_space and user_id=v_user and status not in ('cancelled','ended') for update;

  if v_subscription.status <> 'active' or v_subscription.current_period_end is null
     or v_subscription.current_period_end <= v_now or v_subscription.current_period_end > v_now + interval '1 month'
     or v_subscription.payment_method_id is not null then
    raise exception 'Reset Replayfix before proving a refund on its only paid month';
  end if;
  select count(*) into v_refunds from public.refunds where space_id=v_space and payment_id=v_payment.id;
  select count(*) into v_audit from public.audit_log where space_id=v_space and target_id=v_payment.id
    and action='payment.refund' and target_table='payments';

  if public.apply_payment_reversal(v_payment.reference,'refund',v_payment.amount_kobo) is distinct from 'applied' then
    raise exception 'Full synthetic refund was not applied';
  end if;
  if (select status from public.payments where id=v_payment.id) is distinct from 'reversed' then
    raise exception 'Synthetic payment is not reversed';
  end if;
  if not exists (select 1 from public.subscriptions where id=v_subscription.id and status='past_due'
      and current_period_end=v_now and grace_ends_at=v_now+interval '5 days') then
    raise exception 'Subscription did not enter past due with five days of grace';
  end if;
  if (select count(*) from public.refunds where space_id=v_space and payment_id=v_payment.id) <> v_refunds+1
     or not exists(select 1 from public.refunds where space_id=v_space and payment_id=v_payment.id
       and status='processed' and amount_kobo=v_payment.amount_kobo and reason='refund') then
    raise exception 'Expected exactly one processed synthetic refund entry';
  end if;
  if (select count(*) from public.audit_log where space_id=v_space and target_id=v_payment.id
      and action='payment.refund' and target_table='payments') <> v_audit+1
     or not exists (select 1 from public.audit_log where space_id=v_space and target_id=v_payment.id
       and action='payment.refund' and target_table='payments'
       and details @> jsonb_build_object('full',true,'amount_kobo',v_payment.amount_kobo)) then
    raise exception 'Expected exactly one refund audit entry with the proven amount';
  end if;
  raise notice 'Synthetic full refund proved: payment reversed, subscription past due with five days of grace, one processed refund, and one audit entry. Rolling back.';
end $$;
rollback;
