-- REFUND-ALERT: the owner and admins are told once when a payment needs refunding by hand. Made-up people; rolls back.
-- 1 owner, 2 admin, 3 moderator, 7 an admin set aside. 4 pays twice, 5 pays after cancelling, 6 was marked paid by hand and the transfer then arrives.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(12);
create function pg_temp.u(n integer) returns uuid language sql immutable as $$ select ('46de0000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.start(n integer, p_ref text, p_ago interval) returns void language sql as $$
  insert into public.payments (space_id, user_id, reference, amount_kobo, plan_id, created_at) values (pg_temp.u(90), pg_temp.u(n), p_ref, 500000, pg_temp.u(80), private.rules_now() - p_ago) $$;
create function pg_temp.lands(p_ref text) returns text language sql as $$
  select public.apply_payment_success(p_ref, jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN', 'channel', 'bank_transfer', 'paid_at', private.rules_now())) $$;
create function pg_temp.told() returns text language sql as $$
  select coalesce(string_agg(right(user_id::text, 1) || ' ' || title, ', ' order by user_id, created_at, title), 'nobody') from public.notifications where space_id = pg_temp.u(90) and dedupe_key like 'refund-alert:%' $$;
select set_config('wmt.test_now', '2027-01-01 12:00+01', true);
insert into auth.users (id, email) select pg_temp.u(n), 'alert' || n || '@example.test' from generate_series(1, 7) n;
insert into public.spaces (id, slug, name) values (pg_temp.u(90), 'alert-pay', 'Refund alerts');
insert into public.space_settings (space_id) values (pg_temp.u(90)) on conflict do nothing;
insert into public.memberships (space_id, user_id, role, status)
select pg_temp.u(90), pg_temp.u(n), (array['owner', 'admin', 'moderator', 'member', 'member', 'member', 'admin'])[n]::public.space_role, (case n when 7 then 'deactivated' else 'active' end)::text from generate_series(1, 7) n;
insert into public.member_plans (id, space_id, name, amount_kobo, interval_months, active) values (pg_temp.u(80), pg_temp.u(90), 'Monthly', 500000, 1, true);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select pg_temp.u(90), pg_temp.u(n), pg_temp.u(80), 'past_due', '2026-12-01 12:00+01', '2027-01-01 12:00+01', '2027-01-01 12:00+01' from generate_series(4, 6) n;

select pg_temp.start(4, 'wmt_al_1', '3 hours'), pg_temp.start(4, 'wmt_al_2', '2 hours');
select pg_temp.lands('wmt_al_1');
update public.payments set verified_at = private.rules_now() where reference = 'wmt_al_1';
select is(pg_temp.told(), 'nobody', 'a payment that counts is nobody''s job');
select is(pg_temp.lands('wmt_al_2'), 'applied', 'the second arrives');
select is(pg_temp.told(), '1 A payment to refund, 2 A payment to refund', 'the owner and the admin are told; not a moderator, a member or an admin set aside');
select is((select string_agg(distinct body || ' | ' || url, '+') from public.notifications where dedupe_key like 'refund-alert:%' and space_id = pg_temp.u(90)), 'Someone paid twice. Payments has the steps. | /admin/payments', 'in words with no name or amount, and a link to Payments');
select pg_temp.lands('wmt_al_2');
select is(pg_temp.told(), '1 A payment to refund, 2 A payment to refund', 'Paystack saying it again tells nobody again');
delete from public.notifications where space_id = pg_temp.u(90);

select pg_temp.start(5, 'wmt_al_3', '3 hours');
update public.subscriptions set status = 'cancelled', cancelled_at = private.rules_now() where user_id = pg_temp.u(5);
select is(pg_temp.lands('wmt_al_3'), 'applied', 'a transfer arrives after they cancelled');
select is((select string_agg(distinct title || ' | ' || body, '+') from public.notifications where dedupe_key like 'refund-alert:%' and space_id = pg_temp.u(90)), 'A payment to refund | Someone paid after cancelling. Payments has the steps.', 'and the words say so');
delete from public.notifications where space_id = pg_temp.u(90);

select pg_temp.start(6, 'wmt_al_4', '3 hours');
insert into public.payments (space_id, user_id, reference, amount_kobo, plan_id, status, recorded_manually, created_at, paid_at, verified_at) values (pg_temp.u(90), pg_temp.u(6), 'BANK-0001', 500000, pg_temp.u(80), 'success', true, private.rules_now() - interval '1 hour', private.rules_now() - interval '1 hour', private.rules_now() - interval '1 hour');
update public.subscriptions set status = 'active', current_period_start = private.rules_now(), current_period_end = '2027-02-01 12:00+01' where user_id = pg_temp.u(6);
select is(pg_temp.lands('wmt_al_4'), 'applied', 'the transfer the owner already marked paid arrives');
select is((select string_agg(distinct title || ' | ' || body, '+') from public.notifications where dedupe_key like 'refund-alert:%' and space_id = pg_temp.u(90)), 'A payment to check | It may be the same money counted twice. Look in Payments before refunding.', 'they are told to look first, not to refund');
delete from public.notifications where space_id = pg_temp.u(90);

create function pg_temp.breaks() returns trigger language plpgsql as $$ begin raise exception 'no notices today'; end $$;
create trigger breaks before insert on public.notifications for each row execute function pg_temp.breaks();
select pg_temp.start(5, 'wmt_al_5', '3 hours');
select is(pg_temp.lands('wmt_al_5'), 'applied', 'a notice that fails never stops a payment');
select is((select status::text from public.payments where reference = 'wmt_al_5'), 'success', 'which is recorded');
select ok(not has_function_privilege('authenticated', 'private.refund_alert()', 'execute'), 'nobody can call it');
select * from finish();
rollback;
