-- PAID-UP-TO, the notice (997850): the last paid day is the latest day whose lock the paid time reaches, by the group's own
-- lock and the member's own time zone. The same four cases as PAID-UP-TO in src/lib/membershipWords.test.ts (the page's
-- paidUpTo): change both together. Made-up people only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(17);

create function pg_temp.u(p text) returns uuid language sql as $$ select ('8d000000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.s(p text) returns uuid language sql as $$ select ('8d000000-0000-4000-8000-0000000000' || p)::uuid $$;
-- a0: closes at 11pm. a1: closes at 10:30pm. a2: closes at 12:30am.
-- 11: Lagos, in a0. 12: London, in a0. 13: Lagos, in a1. 14: Lagos, in a2.
insert into auth.users (id, email) select pg_temp.u(x), 'pu-' || x || '@example.test' from unnest(array['11','12','13','14']) x;
update public.profiles set first_name = 'Made-up ' || right(id::text, 2), time_zone = case when id = pg_temp.u('12') then 'Europe/London' else 'Africa/Lagos' end
 where id in (select pg_temp.u(x) from unnest(array['11','12','13','14']) x);
insert into public.spaces (id, slug, name) select pg_temp.s(x), 'pu-' || x, 'Made-up group' from unnest(array['a0','a1','a2']) x;
insert into public.space_settings (space_id, lock_time) values (pg_temp.s('a0'), '23:00'), (pg_temp.s('a1'), '22:30'), (pg_temp.s('a2'), '00:30');
insert into public.memberships (space_id, user_id, role)
values (pg_temp.s('a0'), pg_temp.u('11'), 'member'), (pg_temp.s('a0'), pg_temp.u('12'), 'member'),
       (pg_temp.s('a1'), pg_temp.u('13'), 'member'), (pg_temp.s('a2'), pg_temp.u('14'), 'member');

-- The four cases of PAID-UP-TO.
select is(private.last_paid_day(pg_temp.s('a0'), pg_temp.u('11'), '2026-12-31 23:00+00'), date '2026-12-31',
  'midnight on 1 January: paid up to 31 December (as paidUpTo)');
select is(private.last_paid_day(pg_temp.s('a0'), pg_temp.u('11'), '2027-02-10 22:00+00'), date '2027-02-10',
  'to 11pm on 10 February, the lock: paid up to 10 February, not the 9th (as paidUpTo)');
select is(private.last_paid_day(pg_temp.s('a0'), pg_temp.u('11'), '2027-02-03 13:00+00'), date '2027-02-02',
  'to 2pm on 3 February: the 3rd isn''t paid to its close, so 2 February (as paidUpTo)');
select is(private.last_paid_day(pg_temp.s('a1'), pg_temp.u('13'), '2027-02-10 21:30+00'), date '2027-02-10',
  'a group closing at 10:30pm, paid to 10:30pm: that day (as paidUpTo with its lock)');
select is(private.last_paid_day(pg_temp.s('a1'), pg_temp.u('13'), '2027-02-10 21:29+00'), date '2027-02-09',
  'and a minute before its close: the day before');

-- The member's own time zone: 10pm UTC is 11pm in Lagos (the lock) but 10pm in London (before it).
select is(private.last_paid_day(pg_temp.s('a0'), pg_temp.u('12'), '2027-02-10 22:00+00'), date '2027-02-09',
  'London, paid to 10pm there: the 10th isn''t paid to its close');
select is(private.last_paid_day(pg_temp.s('a0'), pg_temp.u('12'), '2027-02-10 23:00+00'), date '2027-02-10',
  'London, paid to 11pm there: the 10th');

-- A group that closes after midnight: 12:30am on the 11th is the 10th's close (as private.lock_at).
select is(private.last_paid_day(pg_temp.s('a2'), pg_temp.u('14'), '2027-02-10 23:30+00'), date '2027-02-10',
  'closing at 12:30am, paid to 12:30am on the 11th: the 10th');
select is(private.last_paid_day(pg_temp.s('a2'), pg_temp.u('14'), '2027-02-10 23:00+00'), date '2027-02-09',
  'closing at 12:30am, paid to midnight: the 10th hasn''t closed yet, so the 9th');

-- The notice itself, for someone who paid on their last free day and left the page.
select set_config('wmt.test_now', '2027-01-10 15:00+00', true);
insert into public.payments (id, space_id, user_id, kind, status, amount_kobo, currency, reference, created_at)
values ('8d000000-0000-4000-8000-0000000000e1', pg_temp.s('a0'), pg_temp.u('11'), 'membership', 'pending', 500000, 'NGN', 'wmt_r_pu11', '2027-01-10 14:00+00'),
       ('8d000000-0000-4000-8000-0000000000e2', pg_temp.s('a0'), pg_temp.u('11'), 'membership', 'pending', 500000, 'NGN', 'wmt_r_pu12', '2027-01-10 14:50+00');
select private.say_late_payment(p, '2027-02-10 22:00+00') from public.payments p where p.id = '8d000000-0000-4000-8000-0000000000e1';
select is((select body from public.notifications where user_id = pg_temp.u('11') and dedupe_key = 'payment-late:8d000000-0000-4000-8000-0000000000e1'),
  'You''re paid up to 10 February.', 'the notice says the 10th, as the page');
select private.say_late_payment(p, '2027-02-10 22:00+00') from public.payments p where p.id = '8d000000-0000-4000-8000-0000000000e2';
select is((select count(*)::int from public.notifications where dedupe_key = 'payment-late:8d000000-0000-4000-8000-0000000000e2'), 0,
  'still within 30 minutes: no notice, as before');
select is((select count(*)::int from public.notifications where space_id = pg_temp.s('a0') and (title || ' ' || body) ilike '%9 February%'), 0,
  'nobody is told 9 February');

-- Reviewer, #830 28 Dec 07:57: the notice can never undo the payment. Here working out the date fails (a stand-in for any
-- error in it), and a payment that arrives late is still applied, with only a warning and no notice.
insert into public.member_plans (id, space_id, name, amount_kobo) values ('8d000000-0000-4000-8000-0000000000b1', pg_temp.s('a0'), 'Monthly', 500000);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
values (pg_temp.s('a0'), pg_temp.u('12'), '8d000000-0000-4000-8000-0000000000b1', 'past_due', '2026-12-10 22:00+00', '2027-01-10 22:00+00', '2027-01-10 22:00+00');
insert into public.payments (space_id, user_id, reference, amount_kobo, plan_id, created_at)
values (pg_temp.s('a0'), pg_temp.u('12'), 'wmt_r_pu_fail', 500000, '8d000000-0000-4000-8000-0000000000b1', '2027-01-10 12:00+00');
create or replace function private.last_paid_day(p_space uuid, p_user uuid, p_until timestamptz) returns date
  language plpgsql as $$ begin raise exception 'a stand-in fault'; end $$;
select is(public.apply_payment_success('wmt_r_pu_fail', jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
            'channel', 'bank_transfer', 'paid_at', '2027-01-10T15:00:00Z')), 'applied',
  'working out the date fails: the payment is still applied');
select ok((select current_period_end > '2027-01-10 22:00+00' from public.subscriptions where user_id = pg_temp.u('12')),
  'and the month it paid for is there');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u('12') and dedupe_key like 'payment-late:%'), 0,
  'with no notice (only a warning in the log)');

-- Reviewer, #830 28 Dec 08:09: refund_alert keeps the same promise. Its check on payments is made to fail (the column it reads
-- is renamed inside this test's transaction): a duplicate payment's audit row is still written, with only a warning.
alter table public.payments rename column recorded_manually to recorded_manually_gone;
insert into public.audit_log (space_id, action, target_table, target_id, details)
values (pg_temp.s('a0'), 'payment.duplicate', 'payments', '8d000000-0000-4000-8000-0000000000e2', '{"other_reference": "wmt_r_pu11"}');
select is((select count(*)::int from public.audit_log where action = 'payment.duplicate' and target_id = '8d000000-0000-4000-8000-0000000000e2'), 1,
  'refund_alert''s check fails: the duplicate payment is still recorded');
alter table public.payments rename column recorded_manually_gone to recorded_manually;
insert into public.memberships (space_id, user_id, role) select pg_temp.s('a0'), pg_temp.u('13'), 'admin'
 where not exists (select 1 from public.memberships where space_id = pg_temp.s('a0') and user_id = pg_temp.u('13'));
insert into public.audit_log (space_id, action, target_table, target_id, details)
values (pg_temp.s('a0'), 'payment.duplicate', 'payments', '8d000000-0000-4000-8000-0000000000e1', '{"other_reference": "wmt_r_pu12"}');
select is((select title from public.notifications where dedupe_key = 'refund-alert:8d000000-0000-4000-8000-0000000000e1' limit 1), 'A payment to refund',
  'and when nothing fails, the admins are told as before');

select * from finish();
rollback;
