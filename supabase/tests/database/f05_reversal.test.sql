-- F-05: apply consecutive successful synthetic periods, then reverse one.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=extensions,public;
select plan(6);
select set_config('wmt.test_now','2027-03-16 10:00:00+00',true);
insert into auth.users(id,email) values ('f0500000-0000-4000-8000-000000000001','f05-local-only@example.test');
insert into public.spaces(id,slug,name) values ('f0500000-0000-4000-8000-000000000002','f05-local-only','F05 disposable');
insert into public.memberships(space_id,user_id) values ('f0500000-0000-4000-8000-000000000002','f0500000-0000-4000-8000-000000000001');
insert into public.member_plans(id,space_id,name,amount_kobo) values
  ('f0500000-0000-4000-8000-000000000003','f0500000-0000-4000-8000-000000000002','Monthly',500000);
insert into public.payments(space_id,user_id,reference,amount_kobo,status) values
  ('f0500000-0000-4000-8000-000000000002','f0500000-0000-4000-8000-000000000001','f05-synthetic-1',500000,'pending'),
  ('f0500000-0000-4000-8000-000000000002','f0500000-0000-4000-8000-000000000001','f05-synthetic-2',500000,'pending');
do $$
declare d jsonb := '{"status":"success","amount":500000,"currency":"NGN","channel":"bank_transfer","paid_at":"2027-03-15T10:00:00Z"}'::jsonb;
begin
  if public.apply_payment_success('f05-synthetic-1',d) <> 'applied'
    or public.apply_payment_success('f05-synthetic-2',d) <> 'applied' then raise exception 'F-05 setup failed'; end if;
end $$;
select results_eq($$ select current_period_start,current_period_end from public.subscriptions where user_id='f0500000-0000-4000-8000-000000000001' $$,
  $$ values ('2027-04-15 10:00+00'::timestamptz,'2027-05-15 10:00+00'::timestamptz) $$,
  'F-05: two verified fixture payments produced consecutive periods');

create function pg_temp.try_reversal(p_ref text) returns text language plpgsql as $$
declare v_constraint text;
begin
  return public.apply_payment_reversal(p_ref,'chargeback',500000);
exception when check_violation then
  get stacked diagnostics v_constraint = CONSTRAINT_NAME;
  return sqlstate||':'||v_constraint;
end $$;
select is(pg_temp.try_reversal('f05-synthetic-2'),'applied',
  'F-05: chargeback equal to current period start applies without a constraint error');
select results_eq($$ select status::text,current_period_start,current_period_end,next_charge_at,grace_ends_at
    from public.subscriptions where user_id='f0500000-0000-4000-8000-000000000001' $$,
  $$ values ('active','2027-03-15 10:00+00'::timestamptz,'2027-04-15 10:00+00'::timestamptz,
    '2027-04-15 10:00+00'::timestamptz,null::timestamptz) $$,
  'F-05: exactly the earlier paid month remains available and the stored period is valid');
select is(pg_temp.try_reversal('f05-synthetic-2'),'already','F-05: duplicate reversal is a no-op');
select is((select count(*) from public.payments p join public.refunds r on r.payment_id=p.id
   join public.audit_log a on a.target_id=p.id and a.action='payment.chargeback'
   where p.reference='f05-synthetic-2' and p.status='reversed' and r.status='processed'),1::bigint,
  'F-05: exactly one processed reversal and matching audit entry');
select is((select count(*) from private.overdue_items('f0500000-0000-4000-8000-000000000002',
   'f0500000-0000-4000-8000-000000000001','2027-03-16 10:00+00') where note='membership fee'),0::bigint,
  'F-05: the fee gate does not block a member whose first paid month remains');
select * from finish();
rollback;
