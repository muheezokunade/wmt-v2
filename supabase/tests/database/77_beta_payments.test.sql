-- Dec-58, 3: on 1 Jan the beta members' old-app payments since their move come across, and their
-- paid-until moves on. b1 paid January in the old app; b2 too, after falling past due; b3 didn't;
-- r1 was moved on 1 Jan itself (not the beta), so it isn't touched. Own rows only; rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(7);

insert into auth.users (id, email) values
  ('f7700000-0000-4000-8000-0000000000e1', 'p77-b1@example.test'),
  ('f7700000-0000-4000-8000-0000000000e2', 'p77-b2@example.test'),
  ('f7700000-0000-4000-8000-0000000000e3', 'p77-b3@example.test'),
  ('f7700000-0000-4000-8000-0000000000e4', 'p77-r1@example.test');
insert into migration.old_users (id, email, is_active) values
  ('b7700000-0000-4000-8000-000000000001', 'p77-b1@example.test', true),
  ('b7700000-0000-4000-8000-000000000002', 'p77-b2@example.test', true),
  ('b7700000-0000-4000-8000-000000000003', 'p77-b3@example.test', true),
  ('b7700000-0000-4000-8000-000000000004', 'p77-r1@example.test', true);
insert into migration.id_map (old_table, old_id, new_id, moved_at) values
  ('users', 'b7700000-0000-4000-8000-000000000001', 'f7700000-0000-4000-8000-0000000000e1', '2026-12-20 09:00+00'),
  ('users', 'b7700000-0000-4000-8000-000000000002', 'f7700000-0000-4000-8000-0000000000e2', '2026-12-20 09:00+00'),
  ('users', 'b7700000-0000-4000-8000-000000000003', 'f7700000-0000-4000-8000-0000000000e3', '2026-12-20 09:00+00'),
  ('users', 'b7700000-0000-4000-8000-000000000004', 'f7700000-0000-4000-8000-0000000000e4', '2027-01-01 09:00+00');
-- December, paid in the old app before the beta move.
insert into migration.old_membership_payments (id, user_id, month_start, amount, confirmed, confirmed_at)
select ('b7700000-0000-4000-8000-0000000000d' || n)::uuid, ('b7700000-0000-4000-8000-00000000000' || n)::uuid,
       '2026-12-01', 5000, true, '2026-12-02 10:00+00'
  from generate_series(1, 4) n;

-- 20 Dec: the beta move brings December across (an active membership to 1 Jan).
select set_config('wmt.test_now', '2026-12-20 09:00+00', true);
select migration.run_records('p77-b1@example.test'), migration.run_records('p77-b2@example.test'), migration.run_records('p77-b3@example.test');
-- b2 fell past due in v2 meanwhile.
update public.subscriptions set status = 'past_due', failed_attempts = 1, grace_ends_at = '2027-01-06 00:00+00'
 where user_id = 'f7700000-0000-4000-8000-0000000000e2';
-- Late December, in the old app: b1, b2 and r1 pay January; b3 doesn't.
insert into migration.old_membership_payments (id, user_id, month_start, amount, confirmed, confirmed_at) values
  ('b7700000-0000-4000-8000-0000000000f1', 'b7700000-0000-4000-8000-000000000001', '2027-01-01', 5000, true, '2026-12-28 10:00+00'),
  ('b7700000-0000-4000-8000-0000000000f2', 'b7700000-0000-4000-8000-000000000002', '2027-01-01', 5000, true, '2026-12-29 10:00+00'),
  ('b7700000-0000-4000-8000-0000000000f4', 'b7700000-0000-4000-8000-000000000004', '2027-01-01', 5000, true, '2026-12-29 10:00+00');

-- 1 Jan.
select set_config('wmt.test_now', '2027-01-01 08:00+00', true);
select migration.rerun_beta_payments('2027-01-01');

select results_eq(
  $$ select (select count(*)::int from public.payments where user_id = 'f7700000-0000-4000-8000-0000000000e1'), status::text, current_period_end, next_charge_at
       from public.subscriptions where user_id = 'f7700000-0000-4000-8000-0000000000e1' $$,
  $$ values (2, 'active', '2027-02-01 00:00+00'::timestamptz, '2027-02-01 00:00+00'::timestamptz) $$,
  'b1: January''s old-app payment comes across and paid-until moves to 1 Feb');
select results_eq(
  $$ select status::text, failed_attempts::int, grace_ends_at, current_period_end from public.subscriptions where user_id = 'f7700000-0000-4000-8000-0000000000e2' $$,
  $$ values ('active', 0, null::timestamptz, '2027-02-01 00:00+00'::timestamptz) $$,
  'b2: past due in v2 but paid in the old app: active again, no grace');
select results_eq(
  $$ select (select count(*)::int from public.payments where user_id = 'f7700000-0000-4000-8000-0000000000e3'), current_period_end
       from public.subscriptions where user_id = 'f7700000-0000-4000-8000-0000000000e3' $$,
  $$ values (1, '2027-01-01 00:00+00'::timestamptz) $$, 'b3: nothing new, nothing changed');
select is((select count(*)::int from public.payments where user_id = 'f7700000-0000-4000-8000-0000000000e4'), 0,
  'r1, moved on 1 Jan itself, is left to the 1 Jan move');
select is((select count(*)::int from public.audit_log a join public.subscriptions s on s.id = a.target_id
            where s.user_id = 'f7700000-0000-4000-8000-0000000000e1' and a.action = 'subscription.paid_in_old_app'), 1,
  'the change is audited');

-- Twice: nothing more.
select migration.rerun_beta_payments('2027-01-01');
select is((select count(*)::int from public.payments where user_id in ('f7700000-0000-4000-8000-0000000000e1', 'f7700000-0000-4000-8000-0000000000e2')), 4,
  'a second run adds no payment');
select is((select count(*)::int from public.audit_log a join public.subscriptions s on s.id = a.target_id
            where s.user_id in ('f7700000-0000-4000-8000-0000000000e1', 'f7700000-0000-4000-8000-0000000000e2') and a.action = 'subscription.paid_in_old_app'), 2,
  'and changes nothing more');

select * from finish();
rollback;
