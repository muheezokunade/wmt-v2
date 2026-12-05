-- Dec-46: owners and admins of a Space never get a free trial or a membership fee. The checkout
-- refuses them; making a member an admin ends the subscription they had, so it is never renewed,
-- charged or able to block ticking; a member keeps theirs.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(6);

select set_config('wmt.test_now', '2027-03-10 09:00+00', true);
insert into auth.users (id, email) values
  ('f5100000-0000-4000-8000-0000000000e0', 'x-owner@example.test'),
  ('f5100000-0000-4000-8000-0000000000e1', 'x-member@example.test'),
  ('f5100000-0000-4000-8000-0000000000e2', 'x-promoted@example.test');
insert into public.spaces (id, slug, name) values ('f5100000-0000-4000-8000-0000000000a1', 'x-exempt', 'Exempt');
insert into public.space_settings (space_id) values ('f5100000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, role) values
  ('f5100000-0000-4000-8000-0000000000a1', 'f5100000-0000-4000-8000-0000000000e0', 'owner'),
  ('f5100000-0000-4000-8000-0000000000a1', 'f5100000-0000-4000-8000-0000000000e1', 'member'),
  ('f5100000-0000-4000-8000-0000000000a1', 'f5100000-0000-4000-8000-0000000000e2', 'member');
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values
  ('f5100000-0000-4000-8000-0000000000b1', 'f5100000-0000-4000-8000-0000000000a1', 'Monthly', 500000, 10);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at) values
  ('f5100000-0000-4000-8000-0000000000f1', 'f5100000-0000-4000-8000-0000000000a1', 'f5100000-0000-4000-8000-0000000000e1',
   'f5100000-0000-4000-8000-0000000000b1', 'active', '2027-02-20 10:00+00', '2027-03-20 10:00+00', '2027-03-20 10:00+00'),
  ('f5100000-0000-4000-8000-0000000000f2', 'f5100000-0000-4000-8000-0000000000a1', 'f5100000-0000-4000-8000-0000000000e2',
   'f5100000-0000-4000-8000-0000000000b1', 'past_due', '2027-02-01 10:00+00', '2027-03-01 10:00+00', null);
update public.subscriptions set grace_ends_at = '2027-03-06 10:00+00' where id = 'f5100000-0000-4000-8000-0000000000f2';

select throws_ok($$ select public.begin_membership_payment('f5100000-0000-4000-8000-0000000000a1', 'f5100000-0000-4000-8000-0000000000e0', 'x-owner@example.test') $$,
  'P0001', 'exempt', 'the owner is never asked to pay');
select ok((select count(*) from private.overdue_items('f5100000-0000-4000-8000-0000000000a1', 'f5100000-0000-4000-8000-0000000000e2', private.rules_now())) > 0,
  'before: the member''s unpaid fee blocks ticking');

update public.memberships set role = 'admin'
 where space_id = 'f5100000-0000-4000-8000-0000000000a1' and user_id = 'f5100000-0000-4000-8000-0000000000e2';
select is((select status::text from public.subscriptions where id = 'f5100000-0000-4000-8000-0000000000f2'), 'ended',
  'made an admin: their subscription ends');
select is((select count(*)::int from private.overdue_items('f5100000-0000-4000-8000-0000000000a1', 'f5100000-0000-4000-8000-0000000000e2', private.rules_now())), 0,
  'so it no longer blocks their ticking');
select is((select count(*)::int from public.audit_log where action = 'subscription.ended_exempt' and target_id = 'f5100000-0000-4000-8000-0000000000f2'), 1,
  'logged');
select is((select status::text from public.subscriptions where id = 'f5100000-0000-4000-8000-0000000000f1'), 'active', 'a member keeps theirs');

select * from finish();
rollback;
