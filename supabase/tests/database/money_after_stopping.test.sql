-- MONEY-AFTER-STOPPING (Claude 6's crowd, #27, 23 Dec): nobody pays for days they already have after cancelling, nobody
-- is put out while paid up, and nothing restarts a membership after its member asked for deletion.
-- C cancels with days left. D asks for deletion with a first payment open. E's renewal is refused after they ask.
-- L paid after cancelling before this fix. Made-up people; rolls back. The two-session race was run by hand (#27, 23 Dec).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(17);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('aa285000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid $$;
create function pg_temp.act_as(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated', 'aal', 'aal2')::text, true) $$;
create function pg_temp.at(p interval) returns void language sql as $$ select set_config('wmt.test_now', (now() + p)::text, true) $$;
create function pg_temp.live(p text) returns integer language sql as $$
  select count(*)::int from public.subscriptions where user_id = pg_temp.u(p) and status not in ('cancelled', 'ended') $$;
create function pg_temp.mark(p text, p_ref text) returns void language sql as $$ select public.admin_mark_membership_paid(pg_temp.u('a0'), pg_temp.u(p), p_ref) $$;
create function pg_temp.pay(p text) returns jsonb language sql as $$ select public.begin_membership_payment(pg_temp.u('a0'), pg_temp.u(p), p || '@example.test') $$;

select pg_temp.at('0');
insert into auth.users (id, email) select pg_temp.u(k), 'mas' || k || '@example.test' from unnest(array['1', 'c1', 'd1', 'e1', 'f1']) k;
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'mas', 'Money after stopping');
insert into public.memberships (space_id, user_id, role)
select pg_temp.u('a0'), pg_temp.u(k), (case k when '1' then 'owner' else 'member' end)::public.space_role from unnest(array['1', 'c1', 'd1', 'e1', 'f1']) k;
insert into public.member_plans (id, space_id, name, amount_kobo) values (pg_temp.u('b0'), pg_temp.u('a0'), 'Monthly', 500000);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select pg_temp.u('5' || k), pg_temp.u('a0'), pg_temp.u(k), pg_temp.u('b0'), 'active', now() - interval '20 days', now() + interval '10 days', now() + interval '10 days'
  from unnest(array['c1', 'e1', 'f1']) k;

-- 1. C cancels with ten days left.
select pg_temp.act_as('c1');
select lives_ok($$ select public.cancel_membership(pg_temp.u('a0'), 0) $$, 'STOP-1: C cancels, and leaving costs nothing');
select throws_ok($$ select pg_temp.pay('c1') $$, 'P0001', 'already_leaving', 'STOP-2: C can''t pay again while days are left, even from an old tab');
select pg_temp.act_as('1');
select throws_ok($$ select pg_temp.mark('c1', 'MAS-REF-0001') $$, '22023', 'membership_cancel_pending', 'STOP-3: nor can the owner mark C paid');
select is(pg_temp.live('c1'), 0, 'STOP-4: so no new month starts on top of the days left');
-- The days are over and the nightly job hasn't run yet: now C can pay, and the job leaves them in.
select pg_temp.at('10 days 1 minute');
select lives_ok($$ select pg_temp.mark('c1', 'MAS-REF-0002') $$, 'STOP-5: once the days are over, C can be marked paid');
select private.end_cancelled_memberships();
select is((select status::text from public.memberships where user_id = pg_temp.u('c1')), 'active', 'STOP-6: the nightly job doesn''t put C out, who has paid');
select is(pg_temp.live('c1'), 1, 'STOP-7: and C''s new month stays');
select is((select count(*)::int from public.membership_exits where user_id = pg_temp.u('c1') and ended_at is null), 0, 'STOP-8: the old cancellation is finished');

-- F cancelled and was marked paid before this fix: a live month beside the cancelled one. F isn't put out either.
select pg_temp.at('0'); select pg_temp.act_as('f1');
select public.cancel_membership(pg_temp.u('a0'), 0);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end)
values (pg_temp.u('a0'), pg_temp.u('f1'), pg_temp.u('b0'), 'active', now(), now() + interval '31 days');
select pg_temp.at('11 days'); select private.end_cancelled_memberships();
select is((select status::text from public.memberships where user_id = pg_temp.u('f1')), 'active', 'STOP-9: someone already in that state isn''t put out while paid up');

-- 4. D opens a first payment, asks for deletion, and then the payment lands.
select pg_temp.at('0');
create temp table d_pay as select pg_temp.pay('d1') j;
select pg_temp.act_as('d1'); select public.request_account_deletion();
select is(public.apply_payment_success((select j ->> 'reference' from d_pay), jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN', 'id', 285001)),
  'applied', 'STOP-10: D''s payment is recorded as paid');
select is(pg_temp.live('d1'), 0, 'STOP-11: but it starts no membership');
select is((select count(*)::int from public.audit_log where action = 'payment.after_cancel' and target_id = (select id from public.payments where reference = (select j ->> 'reference' from d_pay))), 1,
  'STOP-12: and it''s flagged for a refund');
select throws_ok($$ select pg_temp.pay('d1') $$, '42501', 'not_allowed', 'STOP-13: D can''t start another payment');
select pg_temp.act_as('1');
select throws_ok($$ select pg_temp.mark('d1', 'MAS-REF-0003') $$, '22023', 'member_unavailable', 'STOP-14: nor be marked paid');

-- 6. E's renewal is refused just after they ask for deletion.
select pg_temp.act_as('e1'); select public.request_account_deletion();
create temp table e_notes as select count(*) n from public.notifications where user_id = pg_temp.u('e1');
select private.renewal_missed(pg_temp.u('5e1'), 'Declined');
select is((select status::text from public.subscriptions where id = pg_temp.u('5e1')), 'ended', 'STOP-15: a refused renewal doesn''t bring the ended membership back');
select is((select count(*) from public.notifications where user_id = pg_temp.u('e1')) - (select n from e_notes), 0::bigint, 'STOP-16: and E isn''t told to pay');
-- An ordinary refused renewal still works as before.
insert into auth.users (id, email) values (pg_temp.u('9'), 'mas9@example.test');
insert into public.memberships (space_id, user_id) values (pg_temp.u('a0'), pg_temp.u('9'));
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_end, next_charge_at) values (pg_temp.u('59'), pg_temp.u('a0'), pg_temp.u('9'), pg_temp.u('b0'), 'active', now(), now());
select private.renewal_missed(pg_temp.u('59'), 'Declined');
select is((select status::text from public.subscriptions where id = pg_temp.u('59')), 'past_due', 'STOP-17: anyone else''s refused renewal is still past due');
select * from finish();
rollback;
