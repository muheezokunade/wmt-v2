-- F18-10: an exit charge's record outlives the account of the member who owed it, and of the
-- admin who settled it (DEC-32). Synthetic data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(6);

select set_config('wmt.test_now', '2027-03-20 10:00+00', true) is null;
insert into auth.users (id, email) values ('f1810100-0000-4000-8000-0000000000a1', 'f18-10-a@example.test'), ('f1810100-0000-4000-8000-0000000000b1', 'f18-10-b@example.test'), ('f1810100-0000-4000-8000-0000000000d1', 'f18-10-admin@example.test');
insert into public.spaces (id, slug, name) values ('f1810100-0000-4000-8000-000000000001', 'f18-10', 'F18-10, disposable');
insert into public.memberships (space_id, user_id, role) values
  ('f1810100-0000-4000-8000-000000000001', 'f1810100-0000-4000-8000-0000000000a1', 'member'),
  ('f1810100-0000-4000-8000-000000000001', 'f1810100-0000-4000-8000-0000000000b1', 'member'),
  ('f1810100-0000-4000-8000-000000000001', 'f1810100-0000-4000-8000-0000000000d1', 'owner');  -- OWNER-ONLY (800000): payments are the owner's
insert into public.member_plans (id, space_id, name, amount_kobo) values ('f1810100-0000-4000-8000-000000000002', 'f1810100-0000-4000-8000-000000000001', 'Monthly', 500000);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select 'f1810100-0000-4000-8000-000000000001', u::uuid, 'f1810100-0000-4000-8000-000000000002', 'active', '2027-03-01 10:00+00', '2027-04-01 10:00+00', '2027-04-01 10:00+00'
  from unnest(array['f1810100-0000-4000-8000-0000000000a1', 'f1810100-0000-4000-8000-0000000000b1']) u;
-- B left too, and the admin collected her exit charge; B keeps her account.
insert into public.membership_exits (space_id, user_id, subscription_id, cancelled_at, access_until, in_trial, days_remaining, amount_kobo, voice_notes,
                                     settled_at, settled_by, settlement_note)
select 'f1810100-0000-4000-8000-000000000001', 'f1810100-0000-4000-8000-0000000000b1', s.id, '2027-03-19', '2027-04-01', false, 13, 6500000, 13,
       '2027-03-19 12:00+00', 'f1810100-0000-4000-8000-0000000000d1', 'F18-10 synthetic cash'
  from public.subscriptions s where s.user_id = 'f1810100-0000-4000-8000-0000000000b1';
create temp table f18_10_q as select (private.exit_quote('f1810100-0000-4000-8000-000000000001', 'f1810100-0000-4000-8000-0000000000a1') ->> 'amount_kobo')::bigint q;
grant select on f18_10_q to authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'f1810100-0000-4000-8000-0000000000a1', 'role', 'authenticated')::text, true) is null;
set local role authenticated;
select public.cancel_membership('f1810100-0000-4000-8000-000000000001', (select q from f18_10_q));
reset role;
-- NO-EXIT-CHARGE: leaving owes nothing now, so her exit is given the charge it would have had before 22 Dec.
update public.membership_exits set amount_kobo = 6500000, voice_notes = 13 where user_id = 'f1810100-0000-4000-8000-0000000000a1';
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'f1810100-0000-4000-8000-0000000000d1', 'role', 'authenticated')::text, true) is null;
select public.admin_settle_membership_exit('f1810100-0000-4000-8000-000000000001',
  (select id from public.membership_exits where user_id = 'f1810100-0000-4000-8000-0000000000a1'), 'collected', 'F18-10 synthetic cash');
reset role;

-- The member deletes her account (DEC-32).
update public.profiles set deletion_requested_at = '2027-03-21 10:00+00' where id = 'f1810100-0000-4000-8000-0000000000a1';
select is(private.delete_account('f1810100-0000-4000-8000-0000000000a1'), true, 'F18-10: the member''s account is deleted');
select is((select count(*)::int from public.membership_exits where space_id = 'f1810100-0000-4000-8000-000000000001'), 2,
  'F18-10: her exit row is kept (with B''s)');
select is((select coalesce(user_id::text, 'no member') || ', ' || amount_kobo || ', settled ' || (settled_at is not null)
             from public.membership_exits where space_id = 'f1810100-0000-4000-8000-000000000001' and user_id is null),
  'no member, 6500000, settled true', 'F18-10: with its amount and settlement, and without her');
select is((select count(*)::int from public.audit_log a where a.action = 'membership.exit_fee_settled' and a.space_id = 'f1810100-0000-4000-8000-000000000001'
            and a.actor_id = 'f1810100-0000-4000-8000-0000000000d1' and exists (select 1 from public.membership_exits e where e.id = a.target_id)), 1,
  'F18-10: the settlement''s audit row still points at a record');
-- The admin who settled it deletes hers.
update public.profiles set deletion_requested_at = '2027-03-21 11:00+00' where id = 'f1810100-0000-4000-8000-0000000000d1';
select lives_ok($$ select private.delete_account('f1810100-0000-4000-8000-0000000000d1') $$,
  'F18-10: the admin who settled an exit charge can delete her account');
select is((select string_agg(coalesce(settled_by::text, 'no one') || ', settled ' || (settled_at is not null), '; ') from public.membership_exits
            where space_id = 'f1810100-0000-4000-8000-000000000001'), 'no one, settled true; no one, settled true',
  'F18-10: both exits stay settled, without the admin''s name');

select * from finish();
rollback;
