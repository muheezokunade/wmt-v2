-- NO-FEE (930000), 1 January: the evening notice, the due notice and the renewal claim from 31 December to 2 January, for a
-- member made free next to one who pays. Made-up people only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(8);
-- The restore test runs this on a copy of a live group too: other people's renewals mustn't be claimed first. Rolls back.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;

create function pg_temp.u(p text) returns uuid language sql as $$ select ('87100000-0000-4000-8000-0000000000' || p)::uuid $$;
select set_config('wmt.test_now', '2026-12-30 12:00+00', true);
insert into auth.users (id, email) select pg_temp.u(x), 'ny-' || x || '@example.test' from unnest(array['01','11','12']) x;
update public.profiles set first_name = 'Made-up ' || right(id::text, 2), time_zone = 'Africa/Lagos'
 where id in (select pg_temp.u(x) from unnest(array['01','11','12']) x);
insert into public.spaces (id, slug, name) values ('87100000-0000-4000-8000-0000000000a0', 'ny-space', 'Made-up group');
insert into public.space_settings (space_id) values ('87100000-0000-4000-8000-0000000000a0');
insert into public.memberships (space_id, user_id, role)
select '87100000-0000-4000-8000-0000000000a0', pg_temp.u(x), (case x when '01' then 'owner' else 'member' end)::public.space_role
  from unnest(array['01','11','12']) x;
insert into public.member_plans (id, space_id, name, amount_kobo) values ('87100000-0000-4000-8000-0000000000b1', '87100000-0000-4000-8000-0000000000a0', 'Monthly', 500000);
-- Both were paid to 1 January (a transfer, no card), so both would get the evening notice and the due notice.
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select '87100000-0000-4000-8000-0000000000a0', pg_temp.u(x), '87100000-0000-4000-8000-0000000000b1', 'active',
       '2026-12-01 08:00+00', '2027-01-01 08:00+00', '2027-01-01 08:00+00'
  from unnest(array['11','12']) x;

-- The owner makes 12 free on the 30th.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('01'), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.set_fee_free('87100000-0000-4000-8000-0000000000a0', pg_temp.u('12'), true, 'A made-up reason');
reset role;
select set_config('request.jwt.claims', '', true);

-- 31 December, the evening before.
select set_config('wmt.test_now', '2026-12-31 15:00+00', true);
select private.renewal_reminders();
select ok((select count(*) from public.notifications where user_id = pg_temp.u('11')) > 0, '31 Dec: the payer gets the evening notice');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u('12')), 0, '31 Dec: the free member gets none');

-- 1 January: the claim, and the due notice it sends to someone without a card.
select set_config('wmt.test_now', '2027-01-01 09:00+00', true);
select is((select count(*)::int from public.claim_renewals(50) c join public.subscriptions s on s.id = c.subscription_id where s.user_id = pg_temp.u('12')), 0,
  '1 Jan: nothing is claimed for the free member');
select ok((select count(*) from public.notifications where user_id = pg_temp.u('11') and title like 'Your membership is due%') > 0, '1 Jan: the payer is told the fee is due');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u('12')), 0, '1 Jan: still nothing for the free member');
select private.queue_due_notifications();
select is((select count(*)::int from public.notifications where user_id = pg_temp.u('12')), 0, '1 Jan: nor from the due notices');

-- 2 January, after the 5 days have started for the payer: nothing blocks the free member, ever.
select set_config('wmt.test_now', '2027-01-07 09:00+00', true);
select private.block_lapsed_memberships();
select is((select count(*)::int from private.overdue_items('87100000-0000-4000-8000-0000000000a0', pg_temp.u('12'), private.rules_now())), 0,
  'after the grace: nothing blocks the free member');
select ok((select count(*) from public.subscriptions where user_id = pg_temp.u('11') and status in ('past_due', 'blocked')) > 0,
  'while the payer who didn''t pay is in grace or blocked, as before');

select * from finish();
rollback;
