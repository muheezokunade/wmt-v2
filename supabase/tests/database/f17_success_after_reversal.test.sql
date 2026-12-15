-- F-17 (Codex's resilience run on #344, "Late success reopened a reversed payment"): a charge.success
-- that arrives after a chargeback or a full refund reversed the payment must not set it paid again or
-- add a period. Synthetic member; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(9);

insert into auth.users (id, email) values ('f1700000-0000-4000-8000-0000000000e1', 'f17-u1@example.test');
insert into public.spaces (id, slug, name) values ('f1700000-0000-4000-8000-0000000000a1', 'f17-rev', 'F-17');
insert into public.memberships (space_id, user_id) values ('f1700000-0000-4000-8000-0000000000a1', 'f1700000-0000-4000-8000-0000000000e1');
insert into public.member_plans (space_id, name, amount_kobo) values ('f1700000-0000-4000-8000-0000000000a1', 'Monthly', 500000);
insert into public.payments (space_id, user_id, reference, amount_kobo, status) values
  ('f1700000-0000-4000-8000-0000000000a1', 'f1700000-0000-4000-8000-0000000000e1', 'f17-charged-back', 500000, 'pending'),
  ('f1700000-0000-4000-8000-0000000000a1', 'f1700000-0000-4000-8000-0000000000e1', 'f17-refunded', 500000, 'pending');

create function pg_temp.success(p_ref text) returns text language sql as $$
  select public.apply_payment_success(p_ref,
    '{"status":"success","amount":500000,"currency":"NGN","channel":"bank_transfer","paid_at":"2027-03-15T10:00:00Z"}'::jsonb)
$$;
create function pg_temp.status(p_ref text) returns text language sql as $$
  select status::text from public.payments where reference = p_ref
$$;
create function pg_temp.paid_to() returns timestamptz language sql as $$
  select current_period_end from public.subscriptions
   where user_id = 'f1700000-0000-4000-8000-0000000000e1' and status not in ('cancelled', 'ended')
$$;

-- A chargeback.
select pg_temp.success('f17-charged-back');
select public.apply_payment_reversal('f17-charged-back', 'chargeback', 500000);
create temp table before_late as select pg_temp.paid_to() as paid_to;
select is(pg_temp.success('f17-charged-back'), 'already', 'F-17: a success after a chargeback is answered already (the webhook stops retrying)');
select is(pg_temp.status('f17-charged-back'), 'reversed', 'F-17: the charged-back payment stays reversed');
select is(pg_temp.paid_to(), (select paid_to from before_late), 'F-17: and her paid-to date doesn''t move');
select is(pg_temp.success('f17-charged-back'), 'already', 'F-17: a second late success is answered the same');
select is((select count(*)::int from public.audit_log a join public.payments p on p.id = a.target_id
            where p.reference = 'f17-charged-back' and a.action = 'payment.success_after_reversal'), 1,
  'F-17: one audit row says a success came after the reversal, however often it comes');

-- A full refund.
select pg_temp.success('f17-refunded');
select public.apply_payment_reversal('f17-refunded', 'refund', 500000, 9170001);
delete from before_late;
insert into before_late select pg_temp.paid_to();
select is(pg_temp.success('f17-refunded'), 'already', 'F-17: a success after a full refund is answered already');
select is(pg_temp.status('f17-refunded'), 'reversed', 'F-17: the refunded payment stays reversed');
select is(pg_temp.paid_to(), (select paid_to from before_late), 'F-17: and her paid-to date doesn''t move');

-- Unchanged: a payment never reversed is still applied, then already.
insert into public.payments (space_id, user_id, reference, amount_kobo, status) values
  ('f1700000-0000-4000-8000-0000000000a1', 'f1700000-0000-4000-8000-0000000000e1', 'f17-normal', 500000, 'pending');
select is(pg_temp.success('f17-normal') || '/' || pg_temp.success('f17-normal'), 'applied/already',
  'F-17: a payment that was never reversed is applied once, then already (as before)');

select * from finish();
rollback;
