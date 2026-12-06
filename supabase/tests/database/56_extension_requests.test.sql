-- D-20 Extensions (Dec-52): ask for more time on a donation or a renewal; only the owner decides.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(22);

select set_config('wmt.test_now', '2026-12-10 09:00+00', true);
insert into auth.users (id, email) values
  ('a5600000-0000-4000-8000-0000000000a1', 'ext-owner@example.test'),
  ('a5600000-0000-4000-8000-0000000000a2', 'ext-admin@example.test'),
  ('a5600000-0000-4000-8000-0000000000a3', 'ext-amina@example.test'),
  ('a5600000-0000-4000-8000-0000000000a4', 'ext-yusuf@example.test');
update public.profiles set time_zone = 'Africa/Lagos', first_name = 'Amina' where id = 'a5600000-0000-4000-8000-0000000000a3';
insert into public.spaces (id, slug, name) values ('a5600000-0000-4000-8000-0000000000b1', 'ext-fixture', 'Extensions fixture');
insert into public.space_settings (space_id) values ('a5600000-0000-4000-8000-0000000000b1');
insert into public.memberships (space_id, user_id, role) values
  ('a5600000-0000-4000-8000-0000000000b1', 'a5600000-0000-4000-8000-0000000000a1', 'owner'),
  ('a5600000-0000-4000-8000-0000000000b1', 'a5600000-0000-4000-8000-0000000000a2', 'admin'),
  ('a5600000-0000-4000-8000-0000000000b1', 'a5600000-0000-4000-8000-0000000000a3', 'member'),
  ('a5600000-0000-4000-8000-0000000000b1', 'a5600000-0000-4000-8000-0000000000a4', 'member');
insert into public.member_plans (id, space_id, name, amount_kobo) values
  ('a5600000-0000-4000-8000-0000000000c1', 'a5600000-0000-4000-8000-0000000000b1', 'Monthly', 500000);
-- Amina: an open donation due tomorrow 09:00 Lagos, a voice note, and a donation already past due.
insert into public.miss_items (id, space_id, owner_id, member_id, day, kind, due_at, amount_kobo, min_seconds) values
  ('a5600000-0000-4000-8000-0000000000d1', 'a5600000-0000-4000-8000-0000000000b1', 'a5600000-0000-4000-8000-0000000000a3', 'a5600000-0000-4000-8000-0000000000a3', '2026-12-09', 'donation', '2026-12-11 08:00+00', 500000, null),
  ('a5600000-0000-4000-8000-0000000000d2', 'a5600000-0000-4000-8000-0000000000b1', 'a5600000-0000-4000-8000-0000000000a3', 'a5600000-0000-4000-8000-0000000000a3', '2026-12-09', 'reflection_note', '2026-12-11 08:00+00', null, 120),
  ('a5600000-0000-4000-8000-0000000000d3', 'a5600000-0000-4000-8000-0000000000b1', 'a5600000-0000-4000-8000-0000000000a3', 'a5600000-0000-4000-8000-0000000000a3', '2026-12-07', 'donation', '2026-12-09 08:00+00', 500000, null);
-- Amina's renewal is in its grace (ends the 12th); Yusuf's renews in 3 days.
insert into public.subscriptions (id, space_id, user_id, plan_id, status, failed_attempts, current_period_end, next_charge_at, grace_ends_at) values
  ('a5600000-0000-4000-8000-0000000000e1', 'a5600000-0000-4000-8000-0000000000b1', 'a5600000-0000-4000-8000-0000000000a3', 'a5600000-0000-4000-8000-0000000000c1', 'past_due', 1, '2026-12-07 08:00+00', '2026-12-10 08:00+00', '2026-12-12 08:00+00'),
  ('a5600000-0000-4000-8000-0000000000e2', 'a5600000-0000-4000-8000-0000000000b1', 'a5600000-0000-4000-8000-0000000000a4', 'a5600000-0000-4000-8000-0000000000c1', 'active', 0, '2026-12-13 08:00+00', '2026-12-13 08:00+00', null);

create function pg_temp.as_user(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;

set local role authenticated;
-- Amina asks.
select pg_temp.as_user('a5600000-0000-4000-8000-0000000000a3');
insert into ids select 'donation', public.request_extension('donation', 'a5600000-0000-4000-8000-0000000000d1', 'Salary comes on Friday');
select isnt((select id from ids where name = 'donation'), null, 'a member asks for more time on an open donation');
select throws_ok($$ select public.request_extension('donation', 'a5600000-0000-4000-8000-0000000000d2', 'Please') $$,
  '22023', 'not_extendable', 'voice notes can''t be extended');
select throws_ok($$ select public.request_extension('donation', 'a5600000-0000-4000-8000-0000000000d3', 'Please') $$,
  '22023', 'too_late', 'a request after the deadline is refused');
select throws_ok($$ select public.request_extension('donation', 'a5600000-0000-4000-8000-0000000000d1', 'Again please') $$,
  '23505', 'already_asked', 'one open request per item');
select throws_ok($$ select public.request_extension('donation', 'a5600000-0000-4000-8000-0000000000d1', ' ') $$,
  '22023', 'reason_required', 'a reason is required');
insert into ids select 'renewal-grace', public.request_extension('renewal', 'a5600000-0000-4000-8000-0000000000e1', 'Card was replaced');

-- Yusuf can't see Amina's requests, nor ask for her.
select pg_temp.as_user('a5600000-0000-4000-8000-0000000000a4');
select is((select count(*)::int from public.extension_requests), 0, 'a member can''t see other members'' requests');
select throws_ok($$ select public.request_extension('donation', 'a5600000-0000-4000-8000-0000000000d1', 'For her') $$,
  'P0002', 'not_found', 'nor ask on someone else''s item');
insert into ids select 'renewal-upcoming', public.request_extension('renewal', 'a5600000-0000-4000-8000-0000000000e2', 'Travelling that week');

-- An admin sees them but can't decide.
select pg_temp.as_user('a5600000-0000-4000-8000-0000000000a2');
select is((select count(*)::int from public.extension_requests), 3, 'an admin can see the Space''s requests');
select throws_ok(format($$ select public.decide_extension(%L, true, '2026-12-20') $$, (select id from ids where name = 'donation')),
  '42501', 'owner_only', 'a non-owner admin is refused');

-- The owner decides.
select pg_temp.as_user('a5600000-0000-4000-8000-0000000000a1');
select throws_ok(format($$ select public.decide_extension(%L, true, '2026-12-10') $$, (select id from ids where name = 'donation')),
  '22023', 'date_too_early', 'the new date must be after the old deadline');
select is(public.decide_extension((select id from ids where name = 'donation'), true, '2026-12-20', 'Thank you for asking') ->> 'status',
  'approved', 'the owner approves the donation with a new date and a note');
select throws_ok(format($$ select public.decide_extension(%L, false) $$, (select id from ids where name = 'donation')),
  '22023', 'already_decided', 'a decision is final');
select is(public.decide_extension((select id from ids where name = 'renewal-grace'), false, null, 'Please pay this week') ->> 'status',
  'declined', 'the owner declines the renewal in grace');
select is(public.decide_extension((select id from ids where name = 'renewal-upcoming'), true, '2026-12-27') ->> 'status',
  'approved', 'the owner approves the upcoming renewal');
reset role;

select is((select due_at from public.miss_items where id = 'a5600000-0000-4000-8000-0000000000d1'), '2026-12-20 08:00+00'::timestamptz,
  'approved: the donation is due on the new date, at the same time of day in her zone');
select is((select count(*)::int from private.overdue_items('a5600000-0000-4000-8000-0000000000b1', 'a5600000-0000-4000-8000-0000000000a3', '2026-12-15 09:00+00')
            o where o.id = 'a5600000-0000-4000-8000-0000000000d1'), 0,
  'so it isn''t overdue, and doesn''t block ticking, before then');
select results_eq($$ select status::text, grace_ends_at, next_charge_at from public.subscriptions where id = 'a5600000-0000-4000-8000-0000000000e1' $$,
  $$ values ('past_due', '2026-12-12 08:00+00'::timestamptz, '2026-12-10 08:00+00'::timestamptz) $$,
  'declined: the renewal''s grace and deadline stand');
select results_eq($$ select status::text, next_charge_at from public.subscriptions where id = 'a5600000-0000-4000-8000-0000000000e2' $$,
  $$ values ('active', '2026-12-27 08:00+00'::timestamptz) $$,
  'approved: the renewal is charged (or the renew link sent) on the new date');
select is((select count(*)::int from public.notifications where dedupe_key like 'extension-decided:%'), 3,
  'the member is told either way');
select is((select count(*)::int from public.notifications where user_id = 'a5600000-0000-4000-8000-0000000000a1' and url = '/admin/extensions'), 3,
  'each request reached the owner');

-- No answer by the deadline: the original stands. And a past_due renewal approved goes back to active.
set local role authenticated;
select pg_temp.as_user('a5600000-0000-4000-8000-0000000000a3');
insert into ids select 'renewal-again', public.request_extension('renewal', 'a5600000-0000-4000-8000-0000000000e1', 'Trying again');
reset role;
select set_config('wmt.test_now', '2026-12-12 08:30+00', true);
select is(private.expire_extension_requests(), 1, 'an unanswered request expires at the deadline');
select is((select count(*)::int from public.audit_log where target_table = 'extension_requests'), 8,
  'every request and decision is in the audit log (4 asked, 2 approved, 1 declined, 1 expired)');

select * from finish();
rollback;
