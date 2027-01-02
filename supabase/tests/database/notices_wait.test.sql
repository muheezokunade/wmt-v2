-- NOTICES-WAIT: "Your membership is due" and "didn't go through" never arrive in the quiet hours, and are still emailed to someone
-- with no phone signed up. "Last day to pay" doesn't speak of a missed day to someone whose days don't count yet.
-- All due at midnight on 1 January in Lagos. m1 Lagos, no card. m2 Lagos, a card that is refused. m3 Toronto, no card.
-- m4 Lagos, due at 10:00. m1 and m3 haven't accepted the rules; m2 accepts them on the last day to pay; m4 did long ago.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(15);
-- The restore test runs this on a copy of a live group too: other people's renewals mustn't be claimed first. Rolls back.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('fd730000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.at(p text) returns void language sql as $$ select set_config('wmt.test_now', p, true) $$;

insert into auth.users (id, email) select pg_temp.u('e' || n), 'wait-m' || n || '@example.test' from generate_series(1, 4) n;
insert into public.spaces (id, slug, name) values (pg_temp.u('a1'), 'noticeswait', 'Notices wait');
insert into public.space_settings (space_id) values (pg_temp.u('a1'));
insert into public.memberships (space_id, user_id) select pg_temp.u('a1'), pg_temp.u('e' || n) from generate_series(1, 4) n;
update public.profiles set time_zone = 'Africa/Lagos', push_enabled = true where id::text like 'fd730000-%';
update public.profiles set time_zone = 'America/Toronto' where id = pg_temp.u('e3');
delete from private.rules_first where space_id = pg_temp.u('a1');
insert into private.rules_first (space_id, user_id, since, first_day)
select pg_temp.u('a1'), pg_temp.u('e' || n), '2026-12-24', case n when 2 then date '2027-01-06' end from generate_series(1, 3) n;
insert into public.member_plans (id, space_id, name, amount_kobo) values (pg_temp.u('b1'), pg_temp.u('a1'), 'Monthly', 500000);
insert into public.billing_customers (id, space_id, user_id, email) values (pg_temp.u('c2'), pg_temp.u('a1'), pg_temp.u('e2'), 'wait-m2@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, reusable, is_default, last4)
values (pg_temp.u('d2'), pg_temp.u('a1'), pg_temp.u('c2'), 'AUTH_wait', true, true, '4081');
insert into public.subscriptions (id, space_id, user_id, plan_id, payment_method_id, status, current_period_start, current_period_end, next_charge_at)
select pg_temp.u('f' || n), pg_temp.u('a1'), pg_temp.u('e' || n), pg_temp.u('b1'), case when n = 2 then pg_temp.u('d2') end,
       'active', d - interval '1 month', d, d
  from generate_series(1, 4) n, lateral (select case when n = 4 then '2027-01-01 10:00+01'::timestamptz else '2027-01-01 00:00+01' end as d) x;

create function pg_temp.due(n int) returns public.notifications language sql as $$
  select x from public.notifications x where user_id = pg_temp.u('e' || n) and (dedupe_key like 'renew-link:%' or dedupe_key like 'renewal-failed:%') $$;
create function pg_temp.last_day(n int) returns text language sql as $$
  select body from public.notifications where user_id = pg_temp.u('e' || n) and dedupe_key like 'grace-last:%' $$;

-- One minute into 1 January.
select pg_temp.at('2027-01-01 00:01+01');
create temp table charged as select reference from public.claim_renewals(20) where subscription_id = pg_temp.u('f2');
select public.renewal_failed((select reference from charged), 'Insufficient Funds');
select is((pg_temp.due(1)).send_after, '2027-01-01 05:00+01'::timestamptz, 'due at midnight: it waits for 5:00');
select is((pg_temp.due(1)).title || ' | ' || (pg_temp.due(1)).body, 'Your membership is due today | ₦5,000 keeps the platform and community running. Pay from Membership by 11pm on Wednesday 6 January to keep ticking.', 'the same words, with the deadline and its hour (FEE-DEADLINE)');
select is((pg_temp.due(2)).title, 'This month''s ₦5,000 didn''t go through', 'a refused card is told too');
select is((pg_temp.due(2)).send_after, '2027-01-01 05:00+01'::timestamptz, 'and it waits for 5:00');
select is((pg_temp.due(3)).send_after, '2027-01-01 00:01+01'::timestamptz, 'in Toronto it''s 6pm: at once');
select ok((pg_temp.due(1)).urgent and (pg_temp.due(2)).urgent, 'both stay urgent');

-- Nobody has a phone signed up: the sender finds that out at 5:00, and the email goes then.
-- Both senders take the oldest first, a batch at a time. On a copy of staging (the dry run) others are waiting too, older or due
-- at the same time, so each is asked until it has nothing more to give, as the jobs would over their next minutes, and what
-- the email sender gives is kept to count this test's two among it.
create temp table emailed (email text);
create function pg_temp.send_all() returns void language plpgsql as $$
declare n int;
begin
  for i in 1..200 loop
    exit when not exists (select from public.notifications where space_id = pg_temp.u('a1') and push_status = 'queued' and send_after <= private.rules_now());
    perform public.claim_notification_batch(50);
  end loop;
  for i in 1..200 loop
    insert into emailed select email from public.claim_emails(20);
    get diagnostics n = row_count;
    exit when n = 0;
  end loop;
end $$;
select pg_temp.at('2027-01-01 00:20+01');
select pg_temp.send_all();
select is((select count(*)::int from emailed where email in ('wait-m1@example.test', 'wait-m2@example.test')), 0, 'before 5:00 nothing is sent');
select pg_temp.at('2027-01-01 05:05+01');
select pg_temp.send_all();
select is((select count(*)::int from emailed where email in ('wait-m1@example.test', 'wait-m2@example.test')), 2, 'after 5:00 both are emailed');

select pg_temp.at('2027-01-01 10:01+01');
select count(*) from public.claim_renewals(20);
select is((pg_temp.due(4)).send_after, '2027-01-01 10:01+01'::timestamptz, 'due in the day: at once, as before');
select is((select count(*)::int from public.notifications where space_id = pg_temp.u('a1') and title = 'Your membership is due today'), 3, 'each is told once');

-- The last day to pay. Lagos: the grace ends at midnight. Toronto: at 6pm.
update public.subscriptions set status = 'past_due', grace_ends_at = '2027-01-06 00:00+01' where space_id = pg_temp.u('a1');
select pg_temp.at('2027-01-05 10:10+01'); select private.trial_payments();
select pg_temp.at('2027-01-05 15:10+01'); select private.trial_payments();
select is(pg_temp.last_day(1), 'Pay ₦5,000 on your Membership page by 12am tomorrow. If not, ticking pauses from the day after until you pay.', 'hasn''t accepted the rules: no word of a missed day');
select is(pg_temp.last_day(3), 'Pay ₦5,000 on your Membership page by 6pm today. If not, ticking pauses from tomorrow until you pay.', 'the same in Toronto');
select is(pg_temp.last_day(2), 'Pay ₦5,000 on your Membership page by 12am tomorrow. If not, ticking pauses from the day after, and each day until you pay is missed.', 'accepted, and tomorrow counts: it says so');
select is(pg_temp.last_day(4), 'Pay ₦5,000 on your Membership page by 12am tomorrow. If not, ticking pauses from the day after, and each day until you pay is missed.', 'everyone else: the same words');
select is((select count(*)::int from public.notifications where space_id = pg_temp.u('a1') and title = 'Last day to pay'), 4, 'each is told once');

select * from finish();
rollback;
