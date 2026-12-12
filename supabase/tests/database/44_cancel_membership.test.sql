-- PAY-06. Done when: a member can cancel; the early-exit charge (DEC-23) is shown before they
-- confirm; access runs to the period end.
-- u1 paid on 10 Feb (period to 10 Mar) and cancels on 1 Mar: 9 days left (2 to 10 Mar, their date),
-- so 9 × ₦5,000 and 9 buddy voice notes. u2 is in the trial: nothing to pay. u3 is past due: pay
-- first. u4 sees only their own exit.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(18);

insert into auth.users (id, email) values
  ('f6000000-0000-4000-8000-0000000000e1', 'p6-u1@example.test'),
  ('f6000000-0000-4000-8000-0000000000e2', 'p6-u2@example.test'),
  ('f6000000-0000-4000-8000-0000000000e3', 'p6-u3@example.test'),
  ('f6000000-0000-4000-8000-0000000000e4', 'p6-u4@example.test');
insert into public.spaces (id, slug, name) values ('f6000000-0000-4000-8000-0000000000a1', 'p6-cancel', 'Cancel');
insert into public.space_settings (space_id) values ('f6000000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id)
select 'f6000000-0000-4000-8000-0000000000a1', u
  from unnest(array['f6000000-0000-4000-8000-0000000000e1', 'f6000000-0000-4000-8000-0000000000e2',
                    'f6000000-0000-4000-8000-0000000000e3', 'f6000000-0000-4000-8000-0000000000e4']::uuid[]) u;
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values
  ('f6000000-0000-4000-8000-0000000000b1', 'f6000000-0000-4000-8000-0000000000a1', 'Monthly', 500000, 10);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, trial_ends_at, current_period_start, current_period_end, next_charge_at) values
  ('f6000000-0000-4000-8000-0000000000f1', 'f6000000-0000-4000-8000-0000000000a1', 'f6000000-0000-4000-8000-0000000000e1', 'f6000000-0000-4000-8000-0000000000b1',
   'active', null, '2027-02-10 10:00+00', '2027-03-10 10:00+00', '2027-03-10 10:00+00'),
  ('f6000000-0000-4000-8000-0000000000f2', 'f6000000-0000-4000-8000-0000000000a1', 'f6000000-0000-4000-8000-0000000000e2', 'f6000000-0000-4000-8000-0000000000b1',
   'trialing', '2027-03-05 10:00+00', null, null, null),
  ('f6000000-0000-4000-8000-0000000000f3', 'f6000000-0000-4000-8000-0000000000a1', 'f6000000-0000-4000-8000-0000000000e3', 'f6000000-0000-4000-8000-0000000000b1',
   'past_due', null, '2027-01-28 10:00+00', '2027-02-28 10:00+00', '2027-03-01 10:00+00'),
  ('f6000000-0000-4000-8000-0000000000f4', 'f6000000-0000-4000-8000-0000000000a1', 'f6000000-0000-4000-8000-0000000000e4', 'f6000000-0000-4000-8000-0000000000b1',
   'active', null, '2027-02-20 10:00+00', '2027-03-20 10:00+00', '2027-03-20 10:00+00');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
select set_config('wmt.test_now', '2027-03-01 09:00+00', true);   -- 10am in Lagos, 1 Mar

-- The quote, before confirming ------------------------------------------------------------------------
select pg_temp.act_as('f6000000-0000-4000-8000-0000000000e1');
select results_eq(
  $$ select (q ->> 'in_trial')::boolean, (q ->> 'days_remaining')::int, (q ->> 'amount_kobo')::bigint, (q ->> 'voice_notes')::int,
            (q ->> 'access_until')::timestamptz
       from (select public.membership_exit_quote('f6000000-0000-4000-8000-0000000000a1') q) x $$,
  $$ values (false, 9, 4500000::bigint, 9, '2027-03-10 10:00+00'::timestamptz) $$,
  'after the trial: ₦5,000 for each of the 9 days left, and 9 buddy voice notes, shown first');
select is((select status::text from public.subscriptions where id = 'f6000000-0000-4000-8000-0000000000f1'), 'active', 'asking changes nothing');

-- Cancel ------------------------------------------------------------------------------------------------
select throws_ok($$ select public.cancel_membership('f6000000-0000-4000-8000-0000000000a1', 4000000) $$, 'P0001', 'quote_changed',
  'a charge other than the one shown is refused');
select is((public.cancel_membership('f6000000-0000-4000-8000-0000000000a1', 4500000) ->> 'amount_kobo')::bigint, 4500000::bigint,
  'confirming the charge shown cancels');
reset role;
select results_eq(
  $$ select status::text, cancel_at_period_end, cancelled_at is not null, next_charge_at from public.subscriptions where id = 'f6000000-0000-4000-8000-0000000000f1' $$,
  $$ values ('cancelled', true, true, null::timestamptz) $$, 'cancelled: no more renewals');
select results_eq(
  $$ select amount_kobo, voice_notes, days_remaining, access_until, settled_at from public.membership_exits where user_id = 'f6000000-0000-4000-8000-0000000000e1' $$,
  $$ values (4500000::bigint, 9, 9, '2027-03-10 10:00+00'::timestamptz, null::timestamptz) $$, 'the charge is recorded for an admin to collect (A-03)');
select is((select count(*)::int from public.audit_log where action = 'subscription.cancelled' and target_id = 'f6000000-0000-4000-8000-0000000000f1'), 1,
  'and logged');
select is((select count(*)::int from public.payments where user_id = 'f6000000-0000-4000-8000-0000000000e1'), 0, 'nothing is charged by itself');
select is((select status from public.memberships where user_id = 'f6000000-0000-4000-8000-0000000000e1'), 'active', 'access runs on');
select pg_temp.act_as('f6000000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.cancel_membership('f6000000-0000-4000-8000-0000000000a1', 0) $$, 'P0001', 'nothing_to_cancel', 'only once');
reset role;
select is((select count(*)::int from public.claim_renewals(50) where subscription_id = 'f6000000-0000-4000-8000-0000000000f1'), 0,
  'not charged on the renewal date');

-- In the trial; past due ---------------------------------------------------------------------------------
select pg_temp.act_as('f6000000-0000-4000-8000-0000000000e2');
select results_eq(
  $$ select (q ->> 'in_trial')::boolean, (q ->> 'amount_kobo')::bigint, (q ->> 'voice_notes')::int
       from (select public.cancel_membership('f6000000-0000-4000-8000-0000000000a1', 0) q) x $$,
  $$ values (true, 0::bigint, 0) $$, 'in the trial: nothing to pay');
select pg_temp.act_as('f6000000-0000-4000-8000-0000000000e3');
select throws_ok($$ select public.cancel_membership('f6000000-0000-4000-8000-0000000000a1', 0) $$, 'P0001', 'not_cancellable',
  'past due: the unpaid renewal comes first');

-- Own rows only ------------------------------------------------------------------------------------------
select pg_temp.act_as('f6000000-0000-4000-8000-0000000000e4');
select is((select count(*)::int from public.membership_exits), 0, 'another member sees no one''s exit');
reset role;

-- Access ends at the period end -------------------------------------------------------------------------
select set_config('wmt.test_now', '2027-03-06 09:00+00', true);
-- Checked on this test's own rows: on a restored copy of staging (F-09), other cancelled memberships
-- end too (Muheez's PAY-06 live test, 12 Dec), so the function's count isn't ours alone.
select private.end_cancelled_memberships();
select results_eq($$ select id::text, status::text from public.subscriptions where id in ('f6000000-0000-4000-8000-0000000000f1', 'f6000000-0000-4000-8000-0000000000f2') order by id $$,
  $$ values ('f6000000-0000-4000-8000-0000000000f1', 'active'), ('f6000000-0000-4000-8000-0000000000f2', 'ended') $$,
  'the trial member''s access ends with the trial');
select set_config('wmt.test_now', '2027-03-10 10:30+00', true);
select private.end_cancelled_memberships();
select is((select status::text from public.subscriptions where id = 'f6000000-0000-4000-8000-0000000000f1'), 'ended',
  'the paid member''s at the end of the paid month');
select results_eq(
  $$ select s.status::text, m.status from public.subscriptions s join public.memberships m on m.user_id = s.user_id and m.space_id = s.space_id
      where s.id = 'f6000000-0000-4000-8000-0000000000f1' $$,
  $$ values ('ended', 'left') $$, 'then the membership ends and they leave the Space');
create temp table before_rerun as
select (select count(*) from public.membership_exits where space_id = 'f6000000-0000-4000-8000-0000000000a1') as exits,
       (select count(*) from public.audit_log where space_id = 'f6000000-0000-4000-8000-0000000000a1') as audits;
select private.end_cancelled_memberships();
select results_eq(
  $$ select (select count(*) from public.membership_exits where space_id = 'f6000000-0000-4000-8000-0000000000a1'),
            (select count(*) from public.audit_log where space_id = 'f6000000-0000-4000-8000-0000000000a1') $$,
  $$ select exits, audits from before_rerun $$, 'safe to run twice');

select * from finish();
rollback;
