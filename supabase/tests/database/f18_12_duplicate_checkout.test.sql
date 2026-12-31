-- F18-12: two checkouts open at once, both paid (Muheez, 15 Dec, #27): both recorded, one month given,
-- the second flagged for a refund by hand. Synthetic data; rolls back.
-- The two-session race is supabase/tests/f18_12_duplicate_checkout_local.sh.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(35);

select set_config('wmt.test_now', now()::text, true) is null;
insert into auth.users (id, email)
select ('f1812000-0000-4000-8000-0000000000' || x)::uuid, 'f18-12-' || x || '@example.test' from unnest(array['a1','a2','a3','a4','a5','a6','d1']) x;
insert into public.spaces (id, slug, name) values ('f1812000-0000-4000-8000-000000000001', 'f18-12', 'F18-12, disposable');
insert into public.memberships (space_id, user_id, role)
select 'f1812000-0000-4000-8000-000000000001', ('f1812000-0000-4000-8000-0000000000' || x)::uuid, (case x when 'd1' then 'owner' else 'member' end)::public.space_role
  from unnest(array['a1','a2','a3','a4','a5','a6','d1']) x;
insert into public.member_plans (id, space_id, name, amount_kobo) values ('f1812000-0000-4000-8000-000000000002', 'f1812000-0000-4000-8000-000000000001', 'Monthly', 500000);
-- Each is paid to four days from now.
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select 'f1812000-0000-4000-8000-000000000001', ('f1812000-0000-4000-8000-0000000000' || x)::uuid, 'f1812000-0000-4000-8000-000000000002', 'active',
       now() - interval '27 days', now() + interval '4 days', now() + interval '4 days' from unnest(array['a1','a2','a3','a4','a5','a6']) x;

-- A checkout she opened p_opened ago, and Paystack's word that it was paid p_paid ago.
create function pg_temp.opened(p_user text, p_ref text, p_opened interval) returns void language plpgsql as $$
declare v uuid;
begin
  insert into public.invoices (space_id, user_id, kind, amount_kobo, currency, status, due_at)
  values ('f1812000-0000-4000-8000-000000000001', ('f1812000-0000-4000-8000-0000000000' || p_user)::uuid, 'membership', 500000, 'NGN', 'open', now() - p_opened) returning id into v;
  insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, kind, status, created_at)
  values ('f1812000-0000-4000-8000-000000000001', ('f1812000-0000-4000-8000-0000000000' || p_user)::uuid, v, p_ref, 500000, 'NGN', 'membership', 'pending', now() - p_opened);
end $$;
create sequence pg_temp.ids start 91200001;
create function pg_temp.paid(p_ref text, p_paid interval) returns text language plpgsql as $$
declare r text;
begin
  r := public.apply_payment_success(p_ref, jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
         'id', nextval('pg_temp.ids'), 'paid_at', (now() - p_paid)::text, 'channel', 'card'));
  -- One transaction has one clock: put the moment we recorded it where it would have been.
  update public.payments set verified_at = now() - p_paid where reference = p_ref;
  return r;
end $$;
create function pg_temp.ahead(p_user text) returns text language sql as $$
  select case when current_period_end = now() + interval '4 days' then 'no month added'
              when current_period_end = ((now() + interval '4 days') at time zone 'Africa/Lagos' + interval '1 month') at time zone 'Africa/Lagos' then 'one month'
              when current_period_end = ((now() + interval '4 days') at time zone 'Africa/Lagos' + interval '2 months') at time zone 'Africa/Lagos' then 'two months'
              else current_period_end::text end || ', ' || status
    from public.subscriptions where user_id = ('f1812000-0000-4000-8000-0000000000' || p_user)::uuid $$;
create function pg_temp.flags(p_ref text) returns text language sql as $$
  select coalesce(string_agg(action, ',' order by action), 'none') from public.audit_log
   where target_id = (select id from public.payments where reference = p_ref) and action in ('payment.duplicate', 'payment.duplicate_kept') $$;

-- a1: an old window left open, a new one paid, then the old one paid three days later.
select pg_temp.opened('a1', 'f1812-a1-old', '5 days'), pg_temp.opened('a1', 'f1812-a1-new', '3 days 1 minute');
select is(pg_temp.paid('f1812-a1-new', '3 days'), 'applied', 'F18-12: the new checkout is paid');
select is(pg_temp.ahead('a1'), 'one month, active', 'F18-12: it gives her month');
select is(pg_temp.paid('f1812-a1-old', '0'), 'applied', 'F18-12: the old window is paid too, and recorded');
select is(pg_temp.ahead('a1'), 'one month, active', 'F18-12: it gives no second month');
select is((select string_agg(status::text, ',') from public.payments where reference like 'f1812-a1-%'), 'success,success', 'F18-12: both stay recorded as paid');
select is(pg_temp.flags('f1812-a1-old') || '/' || pg_temp.flags('f1812-a1-new'), 'payment.duplicate/none', 'F18-12: only the second is flagged');
select is((select details ->> 'other_reference' from public.audit_log where action = 'payment.duplicate'
            and target_id = (select id from public.payments where reference = 'f1812-a1-old')), 'f1812-a1-new', 'F18-12: the flag names the payment that gave the month');
select is((select count(*)::int from public.refunds r join public.payments p on p.id = r.payment_id where p.reference like 'f1812-%'), 0, 'F18-12: nothing is refunded by itself');
-- PAY-LATE: on this test's one clock the first payment also lands days after it was started, so that one is said.
select is((select string_agg(dedupe_key, ',') from public.notifications where user_id = 'f1812000-0000-4000-8000-0000000000a1'),
  (select 'payment-late:' || id from public.payments where reference = 'f1812-a1-new'), 'F18-12: she gets no message about it');
select is(pg_temp.paid('f1812-a1-old', '0'), 'already', 'F18-12: the same webhook again changes nothing');
select is(pg_temp.flags('f1812-a1-old'), 'payment.duplicate', 'F18-12: and flags it once');

-- The admin page and the nightly check.
create function pg_temp.as_admin() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'f1812000-0000-4000-8000-0000000000d1', 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
-- PAY-WRONG: the member's own receipt says which one came second.
create function pg_temp.mine(p_user text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'f1812000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select string_agg(x::text, ',') into v from public.my_double_payments('f1812000-0000-4000-8000-000000000001') x;
  execute 'reset role';
  return coalesce((select p.reference from public.payments p where p.id::text = v), v, 'none');
end $$;
select is(pg_temp.mine('a1'), 'f1812-a1-old', 'PAY-WRONG: she is told which payment was the second');
select is(pg_temp.mine('a2') || '/' || pg_temp.mine('d1'), 'none/none', 'PAY-WRONG: nobody else is, admins included');
select ok(not has_function_privilege('anon', 'public.my_double_payments(uuid)', 'execute'), 'PAY-WRONG: not callable signed out');
select pg_temp.as_admin();
select is((select string_agg((x ->> 'reference') || ' ' || (x ->> 'duplicate') || ' ' || (x ->> 'refundable'), ', ' order by x ->> 'reference')
             from jsonb_array_elements(public.admin_payment_overview('f1812000-0000-4000-8000-000000000001') -> 'payments') x where x ->> 'reference' like 'f1812-a1-%'),
  'f1812-a1-new false true, f1812-a1-old true true', 'F18-12: the admin page flags the second, and it can be refunded');
reset role;
select is((select string_agg((x ->> 'reference') || ' after ' || (x ->> 'other_reference'), ',')
             from jsonb_array_elements((public.reconcile_payments(now() - interval '1 hour', now() + interval '1 hour', '[]')).possible_duplicate) x where x ->> 'reference' like 'f1812-a1-%'),
  'f1812-a1-old after f1812-a1-new', 'F18-12: the nightly check lists it though they were paid three days apart');

-- The flagged one is refunded by hand.
select is(public.apply_payment_reversal('f1812-a1-old', 'refund', 500000, 91290001), 'applied', 'F18-12: the second is refunded');
select is(pg_temp.ahead('a1'), 'one month, active', 'F18-12: that takes no month from her');
select is(pg_temp.mine('a1'), 'none', 'PAY-WRONG: once refunded, nothing says paid twice');

-- a2: the first one is refunded instead. She has still paid once.
select pg_temp.opened('a2', 'f1812-a2-old', '2 hours'), pg_temp.opened('a2', 'f1812-a2-new', '1 hour');
select pg_temp.paid('f1812-a2-new', '50 minutes'), pg_temp.paid('f1812-a2-old', '10 minutes');
select is(public.apply_payment_reversal('f1812-a2-new', 'chargeback', 500000, null), 'applied', 'F18-12: the payment that gave the month is charged back');
select is(pg_temp.ahead('a2') || '/' || pg_temp.flags('f1812-a2-old'), 'one month, active/payment.duplicate,payment.duplicate_kept', 'F18-12: the second payment now pays for that month');
select is(pg_temp.mine('a2'), 'none', 'PAY-WRONG: so it isn''t called paid twice');
select is(public.apply_payment_reversal('f1812-a2-old', 'refund', 500000, 91290002), 'applied', 'F18-12: and if that is refunded as well');
select is(pg_temp.ahead('a2'), 'no month added, active', 'F18-12: the month goes');

-- a3: the older checkout is paid first; the newer one, already open, is the second.
select pg_temp.opened('a3', 'f1812-a3-old', '2 hours'), pg_temp.opened('a3', 'f1812-a3-new', '1 hour');
select pg_temp.paid('f1812-a3-old', '50 minutes'), pg_temp.paid('f1812-a3-new', '10 minutes');
select is(pg_temp.ahead('a3') || '/' || pg_temp.flags('f1812-a3-new'), 'one month, active/payment.duplicate', 'F18-12: whichever is paid second gives no month');

-- LAUNCH-EVENING, a7: the owner marked the transfer paid by hand, then it arrived.
insert into auth.users (id, email) values ('f1812000-0000-4000-8000-0000000000a7', 'f18-12-a7@example.test');
insert into public.memberships (space_id, user_id, role) values ('f1812000-0000-4000-8000-000000000001', 'f1812000-0000-4000-8000-0000000000a7', 'member');
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
values ('f1812000-0000-4000-8000-000000000001', 'f1812000-0000-4000-8000-0000000000a7', 'f1812000-0000-4000-8000-000000000002', 'active', now() - interval '27 days', now() + interval '4 days', now() + interval '4 days');
select pg_temp.opened('a7', 'f1812-a7-transfer', '30 minutes');
update public.memberships set role = 'owner' where user_id = 'f1812000-0000-4000-8000-0000000000d1';
select set_config('request.jwt.claims', json_build_object('sub', 'f1812000-0000-4000-8000-0000000000d1', 'role', 'authenticated')::text, true);
select public.admin_mark_membership_paid('f1812000-0000-4000-8000-000000000001', 'f1812000-0000-4000-8000-0000000000a7', 'HAND-0001');
update public.memberships set role = 'owner' where user_id = 'f1812000-0000-4000-8000-0000000000d1';
select is(pg_temp.paid('f1812-a7-transfer', '0'), 'applied', 'LAUNCH-EVENING: the transfer the owner marked paid by hand arrives');
select is(pg_temp.ahead('a7') || '/' || pg_temp.flags('f1812-a7-transfer'), 'one month, active/payment.duplicate', 'LAUNCH-EVENING: one month, and the admins are shown it');
select is(pg_temp.mine('a7'), 'none', 'LAUNCH-EVENING: but the member, who paid once, isn''t told they paid twice');

-- a4: a checkout opened after the first was paid is a second month bought on purpose.
select pg_temp.opened('a4', 'f1812-a4-one', '3 hours');
select pg_temp.paid('f1812-a4-one', '2 hours');
select pg_temp.opened('a4', 'f1812-a4-two', '1 hour');
select pg_temp.paid('f1812-a4-two', '0');
select is(pg_temp.ahead('a4') || '/' || pg_temp.flags('f1812-a4-two'), 'two months, active/none', 'F18-12: a month bought on purpose still counts');
select is(pg_temp.mine('a4'), 'none', 'PAY-WRONG: nor is a month bought on purpose');

-- a5: the old window is paid after the month it was for has run out: it buys the next one.
select pg_temp.opened('a5', 'f1812-a5-old', '50 days'), pg_temp.opened('a5', 'f1812-a5-new', '49 days');
select pg_temp.paid('f1812-a5-new', '48 days');
update public.subscriptions set status = 'past_due', current_period_start = now() - interval '33 days', current_period_end = now() - interval '2 days', grace_ends_at = now() + interval '3 days'
 where user_id = 'f1812000-0000-4000-8000-0000000000a5';
select pg_temp.paid('f1812-a5-old', '0');
select is(pg_temp.flags('f1812-a5-old'), 'none', 'F18-12: paid after her month ran out, it isn''t a duplicate');
select is((select status || ' ' || (current_period_end = ((now() - interval '2 days') at time zone 'Africa/Lagos' + interval '1 month') at time zone 'Africa/Lagos') from public.subscriptions where user_id = 'f1812000-0000-4000-8000-0000000000a5'), 'active true', 'F18-12: it gives the month she needs, from its date (SAME-DATE)');

-- a6: the first was refunded before the second was paid.
select pg_temp.opened('a6', 'f1812-a6-old', '3 hours'), pg_temp.opened('a6', 'f1812-a6-new', '2 hours');
select pg_temp.paid('f1812-a6-new', '1 hour');
select public.apply_payment_reversal('f1812-a6-new', 'refund', 500000, 91290003);
select pg_temp.paid('f1812-a6-old', '0');
select is(pg_temp.ahead('a6') || '/' || pg_temp.flags('f1812-a6-old'), 'one month, active/none', 'F18-12: a refunded payment doesn''t make the next one a duplicate');

select ok(not has_function_privilege('authenticated', 'private.gave_no_month(uuid)', 'execute')
      and not has_function_privilege('anon', 'private.gave_no_month(uuid)', 'execute'), 'F18-12: members can''t call the new helper');
select ok(not has_function_privilege('authenticated', 'public.apply_payment_success(text,jsonb)', 'execute')
      and not has_function_privilege('authenticated', 'public.apply_payment_reversal(text,text,bigint,bigint)', 'execute')
      and not has_function_privilege('authenticated', 'public.reconcile_payments(timestamptz,timestamptz,jsonb)', 'execute')
      and has_function_privilege('authenticated', 'public.admin_payment_overview(uuid)', 'execute'), 'F18-12: who can call the other four is unchanged');

select * from finish();
rollback;
