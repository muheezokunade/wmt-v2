-- ENDED-NEXT-MORNING (20270222997950): "Your 10 days have ended" comes the next morning at 5:30, on the member's own clock.
-- Made-up people. a1: 11pm lock, Lagos. a2: 2am lock, quiet until 7am.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(23);

create function pg_temp.u(n int) returns uuid language sql as $$ select ('e0290000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.lagos(p timestamptz) returns text language sql as $$ select to_char(p at time zone 'Africa/Lagos', 'Dy DD HH24:MI') $$;
create function pg_temp.note(n int) returns public.notifications language sql as $$
  select * from public.notifications where user_id = pg_temp.u(n) and dedupe_key like 'trial-ended:%'
$$;
create function pg_temp.sub(n int) returns public.subscriptions language sql as $$ select * from public.subscriptions where user_id = pg_temp.u(n) $$;

select pg_temp.at('2027-03-01 08:00+00');
insert into auth.users (id, email) select pg_temp.u(n), 'ended-' || n || '@example.test' from generate_series(1, 10) n;
insert into public.spaces (id, slug, name) values
  ('e0290000-0000-4000-8000-0000000000a1', 'ended-a1', 'Ended'), ('e0290000-0000-4000-8000-0000000000a2', 'ended-a2', 'Ended late');
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values
  ('e0290000-0000-4000-8000-0000000000b1', 'e0290000-0000-4000-8000-0000000000a1', 'Monthly', 500000, 10),
  ('e0290000-0000-4000-8000-0000000000b2', 'e0290000-0000-4000-8000-0000000000a2', 'Monthly', 500000, 10);
insert into public.space_settings (space_id, membership_fee_kobo, trial_days, lock_time, quiet_start, quiet_end, use_member_time_zone) values
  ('e0290000-0000-4000-8000-0000000000a1', 500000, 10, '23:00', '23:30', '05:00', true),
  ('e0290000-0000-4000-8000-0000000000a2', 500000, 10, '02:00', '23:30', '07:00', true);
insert into public.memberships (space_id, user_id, role)
select case when n = 6 then 'e0290000-0000-4000-8000-0000000000a2' else 'e0290000-0000-4000-8000-0000000000a1' end::uuid, pg_temp.u(n),
       case when n = 10 then 'owner' else 'member' end::space_role
  from generate_series(1, 10) n;
update public.profiles set push_enabled = id <> pg_temp.u(5) where id in (select pg_temp.u(n) from generate_series(1, 9) n);
update public.profiles set time_zone = 'America/New_York' where id = pg_temp.u(2);
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
select pg_temp.u(n), 'https://push.example.test/ended-' || n, 'k', 'a' from generate_series(1, 9) n;
delete from public.subscriptions where user_id in (select pg_temp.u(n) from generate_series(1, 10) n);
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
select m.space_id, m.user_id, p.id, 'trialing', private.lock_at(m.space_id, m.user_id, '2027-03-14')
  from public.memberships m join public.member_plans p on p.space_id = m.space_id
 where m.user_id in (select pg_temp.u(n) from generate_series(1, 9) n);

-- Sunday 14 March, 23:10 in Lagos: the last free day has just locked.
select pg_temp.at('2027-03-14 22:10+00'); select private.trial_payments();
select is((pg_temp.sub(1)).status::text, 'past_due', 'the free days end at the lock, as before');
select is(pg_temp.lagos((pg_temp.sub(1)).grace_ends_at), 'Fri 19 23:00', 'and so do the five days to pay');
select is(pg_temp.lagos((pg_temp.note(1)).send_after), 'Mon 15 05:30', 'the notice waits for 5:30 the next morning');
select is((pg_temp.note(1)).title || ' | ' || (pg_temp.note(1)).body,
  'Your 10 days have ended | To stay with us, pay ₦5,000 from Membership by 11pm on Friday 19 March and keep ticking.', 'with the same words');
select is((select count(*)::int from public.claim_notification_batch(50) c where c.title like '%have ended'), 0, 'nothing is sent that night');
select is((select count(*)::int from public.claim_emails(20) c where c.title like '%have ended'), 0, 'no email either');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(1) and send_after <= private.rules_now() and dedupe_key like 'trial-ended:%'), 0,
  'and the bell doesn''t show it yet');
select is(pg_temp.note(2), null, 'New York: their last day isn''t over yet');

-- 02:00 in the other group.
select pg_temp.at('2027-03-15 01:10+00'); select private.trial_payments();
select is(pg_temp.lagos((pg_temp.note(6)).send_after), 'Mon 15 07:00', 'a 2am lock: that same morning, after the group''s quiet hours');

-- Overnight, before the notice.
update public.subscriptions set status = 'active', current_period_end = '2027-04-14 22:00+00', next_charge_at = '2027-04-14 22:00+00',
       trial_ends_at = null, grace_ends_at = null, unpaid_since = null where user_id = pg_temp.u(3);
select is(pg_temp.note(3), null, 'paid before the morning: never told to pay');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(10), 'role', 'authenticated', 'aal', 'aal2')::text, true);
select lives_ok($$ select public.set_fee_free('e0290000-0000-4000-8000-0000000000a1', pg_temp.u(4), true, 'made up') $$, 'made free overnight');
select set_config('request.jwt.claims', '', true);
select is(pg_temp.note(4), null, 'made free before the morning: never told to pay');
update public.subscriptions set failed_attempts = 0 where user_id = pg_temp.u(1);
select isnt(pg_temp.note(1), null, 'a change that leaves the fee due keeps the notice');
select isnt(pg_temp.note(7), null, 'and someone else''s payment doesn''t touch theirs');

-- New York, 23:10 on the 14th there (clocks went forward that morning).
select pg_temp.at('2027-03-15 03:10+00'); select private.trial_payments();
select is(to_char((pg_temp.note(2)).send_after at time zone 'America/New_York', 'Dy DD HH24:MI'), 'Mon 15 05:30', 'New York: 5:30 on their own clock');

-- The morning in Lagos.
select pg_temp.at('2027-03-15 04:29+00');
select is((select count(*)::int from public.claim_notification_batch(50) c where c.title like '%have ended'), 0, '5:29: not yet');
select pg_temp.at('2027-03-15 04:30+00');
select set_eq($$ select c.user_id from public.claim_notification_batch(50) c where c.title = 'Your 10 days have ended' $$,
  $$ select pg_temp.u(n) from unnest(array[1, 7, 8, 9]) n $$, '5:30: sent, to those who still owe it, in Lagos only');
select is((pg_temp.note(5)).push_status, 'off', 'notifications off: no push, but the bell has it from 5:30');
select is(pg_temp.lagos((pg_temp.note(5)).send_after), 'Mon 15 05:30', 'at the same time');
update public.subscriptions set status = 'active', trial_ends_at = null, grace_ends_at = null, unpaid_since = null where user_id = pg_temp.u(7);
select isnt(pg_temp.note(7), null, 'paid after it came: what was sent stays in their list');
select private.trial_payments();
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(1) and dedupe_key like 'trial-ended:%'), 1, 'told once');

-- The job was down all night and runs at 10:10: at once, not another day later.
update public.subscriptions set status = 'trialing', trial_ends_at = '2027-03-14 22:00+00', grace_ends_at = null, unpaid_since = null where user_id = pg_temp.u(8);
delete from public.notifications where user_id = pg_temp.u(8);
select pg_temp.at('2027-03-15 09:10+00'); select private.trial_payments();
select is(pg_temp.lagos((pg_temp.note(8)).send_after), 'Mon 15 10:10', 'a late job: told at once');

select is(has_function_privilege('authenticated', 'private.first_morning_after(uuid, uuid, timestamptz)', 'execute')
       or has_function_privilege('authenticated', 'private.drop_waiting_ended_notice()', 'execute')
       or has_function_privilege('anon', 'private.first_morning_after(uuid, uuid, timestamptz)', 'execute'), false, 'members can''t call either function');

select * from finish();
rollback;
