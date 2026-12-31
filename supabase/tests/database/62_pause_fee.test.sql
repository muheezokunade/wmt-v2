-- PAUSE-FEE (Muheez, 28 Dec; it replaces PAY-04's "no fee while paused"): from its start date on a full pause never moves the paid period
-- or the next charge; the trial's end still moves by its length. PAUSE-REQUEST: a pause comes from an admin's approval, or an admin pausing a member.
-- More in pause_keeps_fee_date.test.sql.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(6);
-- The restore test runs this on a copy of a live group too: other people's renewals mustn't be claimed first. Rolls back.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;
create or replace function private.pause_fee_rule_from() returns date language sql immutable set search_path = '' as $r$ select date '2000-01-01' $r$;  -- PAUSE-FEE: made from the start date on: a pause doesn't move a fee date

insert into auth.users (id, email) values
  ('f6200000-0000-4000-8000-0000000000e1', 'pause-paid@example.test'),
  ('f6200000-0000-4000-8000-0000000000e2', 'pause-trial@example.test'),
  ('f6200000-0000-4000-8000-0000000000e3', 'pause-admin@example.test');
insert into public.spaces (id, slug, name) values ('f6200000-0000-4000-8000-0000000000a1', 'p62-pause', 'Pause');
insert into public.space_settings (space_id) values ('f6200000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id)
  select 'f6200000-0000-4000-8000-0000000000a1', u from unnest(array['f6200000-0000-4000-8000-0000000000e1', 'f6200000-0000-4000-8000-0000000000e2']::uuid[]) u;
insert into public.memberships (space_id, user_id, role) values ('f6200000-0000-4000-8000-0000000000a1', 'f6200000-0000-4000-8000-0000000000e3', 'admin');
insert into public.member_plans (id, space_id, name, amount_kobo) values ('f6200000-0000-4000-8000-0000000000b1', 'f6200000-0000-4000-8000-0000000000a1', 'Monthly', 500000);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, trial_ends_at) values
  ('f6200000-0000-4000-8000-0000000000f1', 'f6200000-0000-4000-8000-0000000000a1', 'f6200000-0000-4000-8000-0000000000e1', 'f6200000-0000-4000-8000-0000000000b1',
   'active', '2027-02-10 10:00+00', '2027-03-10 10:00+00', '2027-03-10 10:00+00', null),
  ('f6200000-0000-4000-8000-0000000000f2', 'f6200000-0000-4000-8000-0000000000a1', 'f6200000-0000-4000-8000-0000000000e2', 'f6200000-0000-4000-8000-0000000000b1',
   'trialing', null, null, null, '2027-03-08 10:00+00');

create function pg_temp.as_user(p text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true)
$$;
select set_config('wmt.test_now', '2027-03-01 09:00+00', true);
set local role authenticated;
select pg_temp.as_user('f6200000-0000-4000-8000-0000000000e2');
select public.request_pause('f6200000-0000-4000-8000-0000000000a1', '2027-03-04', '2027-03-10', true, '{}', 'Hospital stay for a small operation.');
select pg_temp.as_user('f6200000-0000-4000-8000-0000000000e3');
select public.admin_create_pause('f6200000-0000-4000-8000-0000000000a1', 'f6200000-0000-4000-8000-0000000000e1', '2027-03-05', '2027-03-14', true, '{}',
  'Raised on WhatsApp: travelling with no signal.');
select public.decide_pause_request((select id from public.pause_requests where user_id = 'f6200000-0000-4000-8000-0000000000e2'), true);
reset role;

select results_eq($$ select current_period_end, next_charge_at from public.subscriptions where id = 'f6200000-0000-4000-8000-0000000000f1' $$,
  $$ values ('2027-03-10 10:00+00'::timestamptz, '2027-03-10 10:00+00'::timestamptz) $$,
  'a 10-day pause leaves her paid period and next charge where they are');
select is((select trial_ends_at from public.subscriptions where id = 'f6200000-0000-4000-8000-0000000000f2'), '2027-03-15 10:00+00'::timestamptz,
  'a 7-day pause in the trial moves the trial''s end 7 days later');

select set_config('wmt.test_now', '2027-03-02 09:00+00', true);
set local role authenticated;
select pg_temp.as_user('f6200000-0000-4000-8000-0000000000e1');
select public.cancel_pause_request((select id from public.pause_requests where user_id = 'f6200000-0000-4000-8000-0000000000e1'));
reset role;
select results_eq($$ select current_period_end, next_charge_at from public.subscriptions where id = 'f6200000-0000-4000-8000-0000000000f1' $$,
  $$ values ('2027-03-10 10:00+00'::timestamptz, '2027-03-10 10:00+00'::timestamptz) $$,
  'nor does cancelling it');
select is((select count(*)::int from public.audit_log where target_id = 'f6200000-0000-4000-8000-0000000000f1'
            and action in ('subscription.paused_fee_moved', 'subscription.pause_cancelled_fee_moved_back')), 0, 'and the audit log says nothing moved');
select is((select status::text from public.subscriptions where id = 'f6200000-0000-4000-8000-0000000000f1'), 'active', 'she stays active throughout');

-- She pays like anyone else: the renewal comes on its own day, inside a pause or not.
set local role authenticated;
select pg_temp.as_user('f6200000-0000-4000-8000-0000000000e3');
select public.admin_create_pause('f6200000-0000-4000-8000-0000000000a1', 'f6200000-0000-4000-8000-0000000000e1', '2027-03-05', '2027-03-14', true, '{}',
  'Raised on WhatsApp: travelling with no signal.');
reset role;
select set_config('wmt.test_now', '2027-03-10 10:05+00', true);
select public.claim_renewals(20);
select is((select status::text || ' ' || unpaid_since::date from public.subscriptions where id = 'f6200000-0000-4000-8000-0000000000f1'), 'past_due 2027-03-10',
  'the renewal falls due on its own day, inside the pause');

select * from finish();
rollback;
