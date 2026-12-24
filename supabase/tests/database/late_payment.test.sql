-- PAY-LATE (Muheez, 23 Dec): a payment that arrives long after it was started tells its member. Made-up people; rolls back.
-- L1 sent a transfer three hours ago. L2 paid within a minute. L3 started two, and both arrive late. L4 cancelled before it arrived.
-- L5 is set aside. L6 bought 12 months. L7 is in Toronto, where the day is still the one before.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(15);
create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('aa540000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid $$;
create function pg_temp.start(p text, p_ref text, p_ago interval, p_plan text default 'b0') returns void language sql as $$
  insert into public.payments (space_id, user_id, reference, amount_kobo, plan_id, created_at) values (pg_temp.u('a0'), pg_temp.u(p), p_ref, 500000, pg_temp.u(p_plan), private.rules_now() - p_ago) $$;
create function pg_temp.lands(p_ref text) returns text language sql as $$
  select public.apply_payment_success(p_ref, jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN', 'channel', 'bank_transfer', 'paid_at', private.rules_now())) $$;
create function pg_temp.said(p text) returns text language sql as $$
  select coalesce(string_agg(title || ' | ' || body || ' | ' || url, ' + '), '-') from public.notifications where user_id = pg_temp.u(p) and dedupe_key like 'payment-late:%' $$;

select set_config('wmt.test_now', '2027-01-01 12:00+01', true);
insert into auth.users (id, email) select pg_temp.u(k), 'late' || k || '@example.test' from unnest(array['1', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']) k;
update public.profiles set time_zone = 'America/Toronto' where id = pg_temp.u('c7');
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'late-pay', 'Late payments');
insert into public.space_settings (space_id) values (pg_temp.u('a0')) on conflict do nothing;
insert into public.memberships (space_id, user_id, role)
select pg_temp.u('a0'), pg_temp.u(k), (case k when '1' then 'owner' else 'member' end)::public.space_role from unnest(array['1', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']) k;
insert into public.member_plans (id, space_id, name, amount_kobo, interval_months, active) values
  (pg_temp.u('b0'), pg_temp.u('a0'), 'Monthly', 500000, 1, true), (pg_temp.u('b12'), pg_temp.u('a0'), 'Yearly', 500000, 12, true);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select pg_temp.u('a0'), pg_temp.u(k), pg_temp.u('b0'), 'past_due', '2026-12-01 12:00+01', '2027-01-01 12:00+01', '2027-01-01 12:00+01' from unnest(array['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7']) k;

select pg_temp.start('c1', 'wmt_late_1', '3 hours'), pg_temp.start('c2', 'wmt_late_2', '1 minute'), pg_temp.start('c3', 'wmt_late_3a', '3 hours'), pg_temp.start('c3', 'wmt_late_3b', '2 hours'),
       pg_temp.start('c4', 'wmt_late_4', '3 hours'), pg_temp.start('c5', 'wmt_late_5', '3 hours'), pg_temp.start('c6', 'wmt_late_6', '3 hours', 'b12');
select is(pg_temp.lands('wmt_late_1'), 'applied', 'L1''s transfer arrives after three hours');
select is(pg_temp.said('c1'), 'Your payment arrived | You''re paid up to 31 January. | /you/membership', 'and L1 is told, with the last day they paid for, as Membership says it');
select is((select (current_period_end - interval '1 day')::date from public.subscriptions where user_id = pg_temp.u('c1')), date '2027-01-31', 'which is right');
select is(pg_temp.lands('wmt_late_1'), 'already', 'Paystack says it again');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u('c1') and dedupe_key like 'payment-late:%'), 1, 'and L1 is told once');
select pg_temp.lands('wmt_late_2');
select is(pg_temp.said('c2'), '-', 'L2 was on the page when it arrived, so there is nothing to tell');
select pg_temp.lands('wmt_late_3a');
-- verified_at is the real clock, so put it on this test's.
update public.payments set verified_at = private.rules_now() where reference = 'wmt_late_3a';
select pg_temp.lands('wmt_late_3b');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u('c3') and dedupe_key like 'payment-late:%'), 1, 'L3 is told of the one that counts; the other is a refund, not more days');
update public.subscriptions set status = 'cancelled', cancelled_at = private.rules_now() where user_id = pg_temp.u('c4');
select is(pg_temp.lands('wmt_late_4'), 'applied', 'L4 cancelled before it arrived');
select is(pg_temp.said('c4'), '-', 'so nobody says they''re paid up');
update public.memberships set status = 'deactivated' where user_id = pg_temp.u('c5');
select pg_temp.lands('wmt_late_5');
select is(pg_temp.said('c5'), '-', 'L5 is set aside and hears nothing');
select pg_temp.lands('wmt_late_6');
select is(pg_temp.said('c6'), 'Your payment arrived | You''re paid up to 31 December 2027. | /you/membership', 'a year ahead, the year is said too');
select set_config('wmt.test_now', '2027-01-02 03:00+01', true);
select pg_temp.start('c7', 'wmt_late_7', '3 hours'); select pg_temp.lands('wmt_late_7');
select is(pg_temp.said('c7'), 'Your payment arrived | You''re paid up to 31 January. | /you/membership', 'the day is the member''s own: 1 January evening in Toronto');
select is((select url from public.notifications where user_id = pg_temp.u('c1') and dedupe_key like 'payment-late:%' limit 1), '/you/membership', 'the tap opens Membership');
-- Whatever goes wrong with the notice, the money is still counted.
create function pg_temp.breaks() returns trigger language plpgsql as $$ begin raise exception 'no notices today'; end $$;
create trigger breaks before insert on public.notifications for each row execute function pg_temp.breaks();
select pg_temp.start('c7', 'wmt_late_8', '3 hours');
select is(pg_temp.lands('wmt_late_8'), 'applied', 'a notice that fails never stops a payment');
select is((select status::text from public.payments where reference = 'wmt_late_8'), 'success', 'which is recorded');
select * from finish();
rollback;
