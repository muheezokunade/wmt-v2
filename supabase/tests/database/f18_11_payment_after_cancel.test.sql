-- F18-11: a membership payment and a cancel never cost a member a month she paid for. A cancel is
-- refused while a payment is in progress; a payment begun before a cancel that arrives after it
-- never restarts the membership and is flagged to admins for a refund by hand (Muheez, 15 Dec).
-- The two-session race is supabase/tests/f18_11_cancel_race_local.sh. Synthetic data; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);

-- The real clock: checkouts are stamped with it.
select set_config('wmt.test_now', now()::text, true) is null;
insert into auth.users (id, email) values
  ('f1811000-0000-4000-8000-0000000000a1', 'f18-11-a@example.test'), ('f1811000-0000-4000-8000-0000000000b1', 'f18-11-b@example.test'),
  ('f1811000-0000-4000-8000-0000000000d1', 'f18-11-admin@example.test');
update public.profiles set time_zone = 'UTC' where id::text like 'f1811000-%';
insert into public.spaces (id, slug, name) values ('f1811000-0000-4000-8000-000000000001', 'f18-11', 'F18-11, disposable');
insert into public.memberships (space_id, user_id, role) values
  ('f1811000-0000-4000-8000-000000000001', 'f1811000-0000-4000-8000-0000000000a1', 'member'),
  ('f1811000-0000-4000-8000-000000000001', 'f1811000-0000-4000-8000-0000000000b1', 'member'),
  ('f1811000-0000-4000-8000-000000000001', 'f1811000-0000-4000-8000-0000000000d1', 'owner');  -- OWNER-ONLY (800000): payments are the owner's
insert into public.member_plans (id, space_id, name, amount_kobo) values ('f1811000-0000-4000-8000-000000000002', 'f1811000-0000-4000-8000-000000000001', 'Monthly', 500000);
-- Both are paid to four days from now.
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select 'f1811000-0000-4000-8000-000000000001', u::uuid, 'f1811000-0000-4000-8000-000000000002', 'active',
       now() - interval '27 days', now() + interval '4 days', now() + interval '4 days'
  from unnest(array['f1811000-0000-4000-8000-0000000000a1', 'f1811000-0000-4000-8000-0000000000b1']) u;

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.quote(p_user text) returns bigint language sql as $$
  select (private.exit_quote('f1811000-0000-4000-8000-000000000001', p_user::uuid) ->> 'amount_kobo')::bigint $$;
create temp table f18_11_q (u text primary key, q bigint);
grant select on f18_11_q to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

-- A opens a checkout to renew, then tries to cancel while it's in progress.
create temp table f18_11_a as select public.begin_membership_payment('f1811000-0000-4000-8000-000000000001', 'f1811000-0000-4000-8000-0000000000a1', 'f18-11-a@example.test') j;
insert into f18_11_q values ('a', pg_temp.quote('f1811000-0000-4000-8000-0000000000a1'));
select pg_temp.as_user('f1811000-0000-4000-8000-0000000000a1');
select throws_ok($$ select public.cancel_membership('f1811000-0000-4000-8000-000000000001', (select q from f18_11_q where u = 'a')) $$,
  'P0001', 'payment_in_progress', 'F18-11: a cancel is refused while her membership payment is in progress');
reset role;

-- B starts a bank transfer; two hours later (no longer "in progress") she cancels; then it clears.
create temp table f18_11_b as select public.begin_membership_payment('f1811000-0000-4000-8000-000000000001', 'f1811000-0000-4000-8000-0000000000b1', 'f18-11-b@example.test') j;
select set_config('wmt.test_now', (now() + interval '2 hours')::text, true) is null;
insert into f18_11_q values ('b', pg_temp.quote('f1811000-0000-4000-8000-0000000000b1'));
select pg_temp.as_user('f1811000-0000-4000-8000-0000000000b1');
select lives_ok($$ select public.cancel_membership('f1811000-0000-4000-8000-000000000001', (select q from f18_11_q where u = 'b')) $$,
  'F18-11: with nothing in progress, B cancels');
reset role;
create temp table f18_11_notes as select count(*) n from public.notifications where user_id = 'f1811000-0000-4000-8000-0000000000b1';
select set_config('wmt.test_now', (now() + interval '3 hours')::text, true) is null;
select is(public.apply_payment_success((select j ->> 'reference' from f18_11_b), jsonb_build_object('status', 'success', 'amount', 500000,
  'currency', 'NGN', 'id', 911001, 'paid_at', (now() + interval '3 hours')::text, 'channel', 'bank_transfer')), 'applied',
  'F18-11: her transfer clears after the cancel and is recorded as paid');
select is((select string_agg(status::text, ',') from public.subscriptions where user_id = 'f1811000-0000-4000-8000-0000000000b1'), 'cancelled',
  'F18-11: it doesn''t restart her membership (no new subscription)');
select is((select count(*)::int from public.audit_log where action = 'payment.after_cancel'
            and target_id = (select id from public.payments where reference = (select j ->> 'reference' from f18_11_b))), 1,
  'F18-11: it is audited as payment.after_cancel');
grant select on f18_11_b to authenticated;
select pg_temp.as_user('f1811000-0000-4000-8000-0000000000d1');
select is((select (x ->> 'after_cancel') || '/' || (x ->> 'refundable') from jsonb_array_elements(public.admin_payment_overview('f1811000-0000-4000-8000-000000000001') -> 'payments') x
            where x ->> 'reference' = (select j ->> 'reference' from f18_11_b)), 'true/true',
  'F18-11: the admin payments view flags it, and it can be refunded by hand');
reset role;
select is((select count(*) from public.notifications where user_id = 'f1811000-0000-4000-8000-0000000000b1') - (select n from f18_11_notes), 0::bigint,
  'F18-11: no message to the member');
select is(public.apply_payment_success((select j ->> 'reference' from f18_11_b), jsonb_build_object('status', 'success', 'amount', 500000,
  'currency', 'NGN', 'id', 911001)), 'already', 'F18-11: the same payment again changes nothing');
select is((select count(*)::int from public.audit_log where action = 'payment.after_cancel'), 1, 'F18-11: and flags it once');

select * from finish();
rollback;
