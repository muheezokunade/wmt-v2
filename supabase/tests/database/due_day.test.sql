-- DUE-DAY: the reminder before a membership payment names the day it's due, on the member's own clock, as Membership does.
-- It goes out 12 to 36 hours ahead, so for a payment due at midnight on 1 January it arrives at midday on 30 December, when
-- "tomorrow" is the wrong day. m1 and m2 in Lagos (no card, card), m3 in London, m4 in Toronto. m5's is due in the afternoon.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(9);
-- The restore test runs this on a copy of a live group too: other people's renewals mustn't be claimed first. Rolls back.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('fd720000-0000-4000-8000-0000000000' || p)::uuid $$;

insert into auth.users (id, email) select pg_temp.u('e' || n), 'dueday-m' || n || '@example.test' from generate_series(1, 5) n;
insert into public.spaces (id, slug, name) values (pg_temp.u('a1'), 'dueday', 'Due day');
insert into public.space_settings (space_id) values (pg_temp.u('a1'));
insert into public.memberships (space_id, user_id) select pg_temp.u('a1'), pg_temp.u('e' || n) from generate_series(1, 5) n;
update public.profiles set time_zone = 'Europe/London' where id = pg_temp.u('e3');
update public.profiles set time_zone = 'America/Toronto' where id = pg_temp.u('e4');
insert into public.member_plans (id, space_id, name, amount_kobo) values (pg_temp.u('b1'), pg_temp.u('a1'), 'Monthly', 500000);
insert into public.billing_customers (id, space_id, user_id, email) values (pg_temp.u('c2'), pg_temp.u('a1'), pg_temp.u('e2'), 'dueday-m2@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, reusable, is_default, last4)
values (pg_temp.u('d2'), pg_temp.u('a1'), pg_temp.u('c2'), 'AUTH_dueday', true, true, '4081');
-- 1 January, 00:00 in Lagos.
insert into public.subscriptions (id, space_id, user_id, plan_id, payment_method_id, status, current_period_start, current_period_end, next_charge_at)
select pg_temp.u('f' || n), pg_temp.u('a1'), pg_temp.u('e' || n), pg_temp.u('b1'), case when n = 2 then pg_temp.u('d2') end,
       'active', d - interval '1 month', d, d
  from generate_series(1, 5) n, lateral (select case when n = 5 then '2027-01-05 15:00+01'::timestamptz else '2027-01-01 00:00+01' end as d) x;

create temp view sent as
select right(user_id::text, 1) as m, title, body from public.notifications
 where space_id = pg_temp.u('a1') and dedupe_key like 'renewal-reminder:%';

select set_config('wmt.test_now', '2026-12-30 12:40+01', true);
select is(private.renewal_reminders(), 4, 'midday on 30 December: the four due on 1 January are told');
select results_eq($$ select title, body from sent where m = '1' $$,
  $$ values ('Your next month starts Friday 1 January', 'Pay ₦5,000 from Membership by 11pm on Wednesday 6 January to keep ticking.') $$,
  'no card: the day it''s due, not "tomorrow"');
select results_eq($$ select title, body from sent where m = '2' $$,
  $$ values ('Your membership renews on Friday 1 January', '₦5,000 from your card ending 4081. To use another card, change it in Membership.') $$,
  'a card: the day it renews');
select is((select title from sent where m = '3'), 'Your next month starts Thursday 31 December', 'in London midnight in Lagos is still 31 December');
select is((select title from sent where m = '4'), 'Your next month starts Thursday 31 December', 'and in Toronto');

-- The key hasn't changed: someone told before this update isn't told again after it.
delete from private.producer_progress where producer = 'renewal';
select set_config('wmt.test_now', '2026-12-30 13:40+01', true);
select private.renewal_reminders();
select is((select count(*)::int from sent), 4, 'an hour later nobody is told twice');
select ok(exists (select 1 from public.notifications where user_id = pg_temp.u('e1') and dedupe_key = 'renewal-reminder:' || pg_temp.u('f1') || ':2027-01-01'),
  'the key is the one from before');

-- Due in the afternoon, told the day before.
delete from private.producer_progress where producer = 'renewal';
select set_config('wmt.test_now', '2027-01-04 09:40+01', true);
select private.renewal_reminders();
select is((select title from sent where m = '5'), 'Your next month starts Tuesday 5 January', 'the day before, it names the day too');
select is((select count(*)::int from public.notifications where space_id = pg_temp.u('a1') and title ~* 'tomorrow'), 0, 'none of them says "tomorrow"');

select * from finish();
rollback;
