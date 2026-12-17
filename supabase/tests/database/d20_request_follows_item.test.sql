-- D-20: a new deadline gets its own reminder, and a request closes by itself once what it's about is dealt with.
-- Own rows only (Space d20-follow); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(19);

select set_config('wmt.test_now', '2026-12-10 09:00+00', true);
-- 1 owner. 2 to 6 members, one case each.
insert into auth.users (id, email) select ('d2000000-0000-4000-8000-0000000000a' || n)::uuid, 'd20-' || n || '@example.test' from generate_series(1, 6) n;
update public.profiles set time_zone = 'Africa/Lagos', first_name = 'Amina' where id::text like 'd2000000-%';
insert into public.spaces (id, slug, name) values ('d2000000-0000-4000-8000-0000000000b1', 'd20-follow', 'D20');
insert into public.space_settings (space_id) values ('d2000000-0000-4000-8000-0000000000b1');
insert into public.memberships (space_id, user_id, role)
select 'd2000000-0000-4000-8000-0000000000b1', ('d2000000-0000-4000-8000-0000000000a' || n)::uuid, case when n = 1 then 'owner' else 'member' end::public.space_role from generate_series(1, 6) n;
insert into public.member_plans (id, space_id, name, amount_kobo) values
  ('d2000000-0000-4000-8000-0000000000c1', 'd2000000-0000-4000-8000-0000000000b1', 'Monthly', 500000);
-- Donations due at 14:00 UTC today, five hours from now.
insert into public.miss_items (id, space_id, owner_id, member_id, day, kind, due_at, amount_kobo)
select ('d2000000-0000-4000-8000-0000000000d' || n)::uuid, 'd2000000-0000-4000-8000-0000000000b1', u, u, '2026-12-07', 'donation', '2026-12-10 14:00+00', 500000
  from generate_series(2, 4) n, lateral (select ('d2000000-0000-4000-8000-0000000000a' || n)::uuid as u) x;
insert into public.subscriptions (id, space_id, user_id, plan_id, status, failed_attempts, current_period_end, next_charge_at, grace_ends_at) values
  ('d2000000-0000-4000-8000-0000000000e5', 'd2000000-0000-4000-8000-0000000000b1', 'd2000000-0000-4000-8000-0000000000a5', 'd2000000-0000-4000-8000-0000000000c1', 'past_due', 1, '2026-12-07 08:00+00', '2026-12-10 08:00+00', '2026-12-12 08:00+00'),
  ('d2000000-0000-4000-8000-0000000000e6', 'd2000000-0000-4000-8000-0000000000b1', 'd2000000-0000-4000-8000-0000000000a6', 'd2000000-0000-4000-8000-0000000000c1', 'active', 0, '2026-12-13 08:00+00', '2026-12-13 08:00+00', null);

create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', 'd2000000-0000-4000-8000-0000000000a' || n, 'role', 'authenticated', 'aal', 'aal2')::text, true) $$;
create function pg_temp.ask(n int, p_kind text, p_target text) returns void language plpgsql as $$
begin perform pg_temp.act_as(n); perform public.request_extension(p_kind, ('d2000000-0000-4000-8000-0000000000' || p_target)::uuid, 'Salary comes on Friday'); end $$;
create function pg_temp.request_of(n int) returns public.extension_requests language sql as $$
  select r from public.extension_requests r where user_id = ('d2000000-0000-4000-8000-0000000000a' || n)::uuid order by status <> 'closed' desc, created_at desc limit 1 $$;
create function pg_temp.told(n int, p_key text) returns int language sql as $$
  select count(*)::int from public.notifications where user_id = ('d2000000-0000-4000-8000-0000000000a' || n)::uuid and dedupe_key like p_key $$;
create function pg_temp.reminders(n int) returns int language sql as $$
  select count(*)::int from public.notifications where user_id = ('d2000000-0000-4000-8000-0000000000a' || n)::uuid and title = 'Donation proof due soon' $$;

-- 1. A reminder before the new deadline. --------------------------------------
select private.queue_due_notifications();
select is(pg_temp.reminders(2), 1, 'D-20: the donation reminder goes out 6 hours before the deadline');
select pg_temp.ask(2, 'donation', 'd2');
select pg_temp.act_as(1);
select public.decide_extension((pg_temp.request_of(2)).id, true, '2026-12-12');
select private.queue_due_notifications();
select is(pg_temp.reminders(2), 1, 'D-20: more time given: no new reminder while the new deadline is far off');
select set_config('wmt.test_now', '2026-12-12 09:00+00', true);
select private.queue_due_notifications();
select is(pg_temp.reminders(2), 2, 'D-20: and one more, 6 hours before the new deadline');
select private.queue_due_notifications();
select is(pg_temp.reminders(2), 2, 'D-20: once only');
select set_config('wmt.test_now', '2026-12-10 09:00+00', true);

-- 2. The request closes with what it's about. ----------------------------------
select pg_temp.ask(3, 'donation', 'd3');
select pg_temp.ask(4, 'donation', 'd4');
select pg_temp.ask(5, 'renewal', 'e5');
select pg_temp.ask(6, 'renewal', 'e6');
select is((pg_temp.request_of(3)).status, 'pending', 'D-20: a request waits for the owner');
update public.miss_items set note = 'Synthetic note' where id = 'd2000000-0000-4000-8000-0000000000d3';
select is((pg_temp.request_of(3)).status, 'pending', 'D-20: an unrelated change to the item leaves it waiting');

update public.miss_items set status = 'submitted', submitted_at = private.rules_now() where id = 'd2000000-0000-4000-8000-0000000000d3';
select is((pg_temp.request_of(3)).status, 'closed', 'D-20: sending the proof closes it');
update public.miss_items set status = 'bailed_out', bailed_at = private.rules_now() where id = 'd2000000-0000-4000-8000-0000000000d4';
select is((pg_temp.request_of(4)).status, 'closed', 'D-20: so does using coins instead');
update public.subscriptions set status = 'active', failed_attempts = 0, grace_ends_at = null, current_period_end = '2027-01-07 08:00+00', next_charge_at = '2027-01-07 08:00+00'
 where id = 'd2000000-0000-4000-8000-0000000000e5';
select is((pg_temp.request_of(5)).status, 'closed', 'D-20: and paying the renewal');
update public.subscriptions set cancel_at_period_end = true where id = 'd2000000-0000-4000-8000-0000000000e6';
select is((pg_temp.request_of(6)).status, 'closed', 'D-20: and cancelling the membership');
select is((select count(*)::int from public.audit_log where action = 'extension.closed' and space_id = 'd2000000-0000-4000-8000-0000000000b1'), 4, 'D-20: each is written down');

select set_config('wmt.test_now', '2026-12-13 09:00+00', true);
select is(private.expire_extension_requests(), 0, 'D-20: nothing is left to expire');
select is(pg_temp.told(3, 'extension-decided:%') + pg_temp.told(4, 'extension-decided:%') + pg_temp.told(5, 'extension-decided:%') + pg_temp.told(6, 'extension-decided:%'), 0,
  'D-20: so nobody is told there was no answer');
select set_config('wmt.test_now', '2026-12-10 09:00+00', true);
select pg_temp.act_as(1);
select throws_ok(format($$ select public.decide_extension(%L, true, '2026-12-20') $$, (pg_temp.request_of(3)).id), '22023', 'already_decided', 'D-20: the owner can''t answer a closed request');

-- An admin sends the proof back: the donation is owed again, and she may ask again.
update public.miss_items set status = 'open', submitted_at = null where id = 'd2000000-0000-4000-8000-0000000000d3';
select lives_ok($$ select pg_temp.ask(3, 'donation', 'd3') $$, 'D-20: sent back by an admin, she can ask again');

-- 3. Deciding still works, for a renewal in its grace and one coming up. ---------
select pg_temp.act_as(1);
update public.subscriptions set cancel_at_period_end = false where id = 'd2000000-0000-4000-8000-0000000000e6';
select pg_temp.ask(6, 'renewal', 'e6');
select pg_temp.act_as(1);
select is(public.decide_extension((pg_temp.request_of(6)).id, true, '2026-12-20') ->> 'status', 'approved', 'D-20: the owner''s yes is recorded as a yes, not closed');
select is((pg_temp.request_of(6)).status, 'approved', 'D-20: on the request too');
select is((select next_charge_at from public.subscriptions where id = 'd2000000-0000-4000-8000-0000000000e6'), '2026-12-20 08:00+00'::timestamptz, 'D-20: and the charge moves to the new date');
select is((select new_due_at from pg_temp.request_of(2)), (select due_at from public.miss_items where id = 'd2000000-0000-4000-8000-0000000000d2'), 'D-20: a donation''s new deadline matches its request');
select * from finish();
rollback;
