-- PAY-04: the day-before reminder names the card only when the renewal will charge one.
-- v1 has a reusable card; v2 pays by transfer (no card); v3's card was disabled. Own rows only (F-09).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(6);

insert into auth.users (id, email) values
  ('f7500000-0000-4000-8000-0000000000e1', 'p75-v1@example.test'),
  ('f7500000-0000-4000-8000-0000000000e2', 'p75-v2@example.test'),
  ('f7500000-0000-4000-8000-0000000000e3', 'p75-v3@example.test');
insert into public.spaces (id, slug, name) values ('f7500000-0000-4000-8000-0000000000a1', 'p75-remind', 'Remind');
insert into public.space_settings (space_id) values ('f7500000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id)
select 'f7500000-0000-4000-8000-0000000000a1', u
  from unnest(array['f7500000-0000-4000-8000-0000000000e1', 'f7500000-0000-4000-8000-0000000000e2', 'f7500000-0000-4000-8000-0000000000e3']::uuid[]) u;
insert into public.member_plans (id, space_id, name, amount_kobo) values
  ('f7500000-0000-4000-8000-0000000000b1', 'f7500000-0000-4000-8000-0000000000a1', 'Monthly', 500000);
insert into public.billing_customers (id, space_id, user_id, email) values
  ('f7500000-0000-4000-8000-0000000000c1', 'f7500000-0000-4000-8000-0000000000a1', 'f7500000-0000-4000-8000-0000000000e1', 'p75-v1@example.test'),
  ('f7500000-0000-4000-8000-0000000000c3', 'f7500000-0000-4000-8000-0000000000a1', 'f7500000-0000-4000-8000-0000000000e3', 'p75-v3@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, reusable, is_default, last4, disabled_at) values
  ('f7500000-0000-4000-8000-0000000000d1', 'f7500000-0000-4000-8000-0000000000a1', 'f7500000-0000-4000-8000-0000000000c1', 'AUTH_p75a', true, true, '4081', null),
  ('f7500000-0000-4000-8000-0000000000d3', 'f7500000-0000-4000-8000-0000000000a1', 'f7500000-0000-4000-8000-0000000000c3', 'AUTH_p75c', true, true, '1234', '2027-03-01 10:00+00');
insert into public.subscriptions (id, space_id, user_id, plan_id, payment_method_id, status, current_period_start, current_period_end, next_charge_at)
select ('f7500000-0000-4000-8000-0000000000f' || x.n)::uuid, 'f7500000-0000-4000-8000-0000000000a1',
       ('f7500000-0000-4000-8000-0000000000e' || x.n)::uuid, 'f7500000-0000-4000-8000-0000000000b1', x.pm::uuid,
       'active', '2027-02-10 10:00+00', '2027-03-10 10:00+00', '2027-03-10 10:00+00'
  from (values ('1', 'f7500000-0000-4000-8000-0000000000d1'), ('2', null), ('3', 'f7500000-0000-4000-8000-0000000000d3')) x(n, pm);

select set_config('wmt.test_now', '2027-03-09 09:00+00', true);
select private.renewal_reminders();

create temp view sent as
select user_id, title, body from public.notifications
 where space_id = 'f7500000-0000-4000-8000-0000000000a1' and dedupe_key like 'renewal-reminder:%';

select is((select count(*)::int from sent), 3, 'one reminder each, the day before');
select results_eq($$ select title, body from sent where user_id = 'f7500000-0000-4000-8000-0000000000e1' $$,
  $$ values ('Your membership renews on Wednesday 10 March', '₦5,000 from your card ending 4081. To use another card, change it in Membership.') $$,
  'a card payer: the card that will be charged');
select results_eq($$ select title, body from sent where user_id = 'f7500000-0000-4000-8000-0000000000e2' $$,
  $$ values ('Your next month starts Wednesday 10 March', 'Pay ₦5,000 from Membership by 11pm on Monday 15 March to keep ticking.') $$,
  'a transfer payer (or a member moved from the old app): no card is named');
select results_eq($$ select title from sent where user_id = 'f7500000-0000-4000-8000-0000000000e3' $$,
  $$ values ('Your next month starts Wednesday 10 March') $$,
  'a disabled card is not charged, so it is not named');

-- PAY-WRONG: a card that has expired by the renewal isn't promised to be charged; one good to the end of that month is.
create function pg_temp.reminder(p_month int) returns text language plpgsql as $$
begin
  delete from public.notifications where space_id = 'f7500000-0000-4000-8000-0000000000a1';
  update public.payment_methods set exp_month = p_month, exp_year = 2027 where authorization_code = 'AUTH_p75a';
  delete from private.producer_progress where producer = 'renewal';   -- one pass an hour
  perform private.renewal_reminders();
  return (select body from sent where user_id = 'f7500000-0000-4000-8000-0000000000e1');
end $$;
select is(pg_temp.reminder(2), '₦5,000 from your card ending 4081, but it has expired. Change it in Membership.', 'expired in February, due on 10 March: it says so');
select is(pg_temp.reminder(3), '₦5,000 from your card ending 4081. To use another card, change it in Membership.', 'expires at the end of March: still good');

select * from finish();
rollback;
