-- FEE-DEADLINE (880000): due at 00:00 on 1 January, the fee can be paid until 11pm on Wednesday 6 January, by every path;
-- the 6th counts by its ticks and the 7th is the first blocked day; the words name the hour; "Ticking is paused" comes first;
-- a card charged on a retry is told it worked; "free days". Made-up people only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(26);

create function pg_temp.u(p text) returns uuid language sql as $$ select ('88000000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select '88000000-0000-4000-8000-0000000000a0'::uuid $$;
select set_config('wmt.test_now', '2026-12-30 12:00+00', true);
-- 11: transfer, due 1 Jan. 12: card refused on 1 Jan. 13: free days end 1 Jan. 14: refund on 2 Jan leaves nothing paid.
-- 15: already past due under the old rule. 16: given more time by the owner. 17: card refused, then charged on day 1.
insert into auth.users (id, email) select pg_temp.u(x), 'fd-' || x || '@example.test' from unnest(array['01','11','12','13','14','15','16','17']) x;
update public.profiles set first_name = 'Made-up ' || right(id::text, 2), time_zone = 'Africa/Lagos'
 where id in (select pg_temp.u(x) from unnest(array['01','11','12','13','14','15','16','17']) x);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'fd-space', 'Made-up group');
insert into public.space_settings (space_id) values (pg_temp.s());
insert into public.memberships (space_id, user_id, role)
select pg_temp.s(), pg_temp.u(x), (case x when '01' then 'owner' else 'member' end)::public.space_role
  from unnest(array['01','11','12','13','14','15','16','17']) x;
insert into public.member_plans (id, space_id, name, amount_kobo) values ('88000000-0000-4000-8000-0000000000b1', pg_temp.s(), 'Monthly', 500000);

-- Due at 00:00 Lagos on 1 January (23:00 UTC on the 31st), as real members' are.
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select pg_temp.s(), pg_temp.u(x), '88000000-0000-4000-8000-0000000000b1', 'active', '2026-11-30 23:00+00', '2026-12-31 23:00+00', '2026-12-31 23:00+00'
  from unnest(array['11','12','17']) x;
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
values (pg_temp.s(), pg_temp.u('13'), '88000000-0000-4000-8000-0000000000b1', 'trialing', '2026-12-31 23:00+00');

-- The deadline, from one rule.
select is(private.fee_deadline(pg_temp.s(), pg_temp.u('11'), '2026-12-31 23:00+00'), '2027-01-06 22:00+00'::timestamptz,
  'due 00:00 1 Jan Lagos: the deadline is 11pm on Wednesday 6 January');
select is(private.deadline_words(pg_temp.s(), pg_temp.u('11'), '2027-01-06 22:00+00'), '11pm on Wednesday 6 January', 'said with its hour');

-- 1 January, 9am: the claim (11 has no card; 12 and 17 are refused) and the end of free days.
select set_config('wmt.test_now', '2027-01-01 08:00+00', true);
select private.renewal_missed(id, 'no reusable card: renew link sent') from public.subscriptions where user_id = pg_temp.u('11');
select private.renewal_missed(id, 'declined') from public.subscriptions where user_id in (pg_temp.u('12'), pg_temp.u('17'));
select private.trial_payments();
select is((select grace_ends_at from public.subscriptions where user_id = pg_temp.u('11')), '2027-01-06 22:00+00'::timestamptz, 'no card: until 11pm on the 6th');
select is((select grace_ends_at from public.subscriptions where user_id = pg_temp.u('12')), '2027-01-06 22:00+00'::timestamptz, 'card refused: the same');
select is((select grace_ends_at from public.subscriptions where user_id = pg_temp.u('13')), '2027-01-06 22:00+00'::timestamptz, 'free days ended: the same');
select is((select unpaid_since from public.subscriptions where user_id = pg_temp.u('12')), '2026-12-31 23:00+00'::timestamptz, 'the due day is kept');
select ok((select body from public.notifications where user_id = pg_temp.u('12') and title like '%didn''t go through%' limit 1)
          like '%by 11pm on Wednesday 6 January to keep ticking.', 'the refused card''s notice names the hour');
select ok((select body from public.notifications where user_id = pg_temp.u('13') order by created_at desc limit 1) like '%by 11pm on Wednesday 6 January%',
  'the free days'' end names the hour');
select is((select count(*)::int from public.notifications where space_id = pg_temp.s() and (title || ' ' || body) ilike '%free trial%'), 0,
  'no notice says "free trial"');

-- Day 1 retry for 12: refused again. The due day and deadline don't move, and the next try is on day 3.
select set_config('wmt.test_now', '2027-01-02 08:00+00', true);
select private.renewal_missed(id, 'declined') from public.subscriptions where user_id = pg_temp.u('12');
select is((select grace_ends_at from public.subscriptions where user_id = pg_temp.u('12')), '2027-01-06 22:00+00'::timestamptz, 'a retry keeps the deadline');
select is((select next_charge_at from public.subscriptions where user_id = pg_temp.u('12')), '2027-01-03 23:00+00'::timestamptz, 'the next try is on day 3');

-- B: 17's card goes through on the day-1 retry, at once: "Your payment arrived".
insert into public.payments (space_id, user_id, kind, status, amount_kobo, currency, reference, created_at)
values (pg_temp.s(), pg_temp.u('17'), 'membership', 'pending', 500000, 'NGN', 'wmt_r_fd17', private.rules_now());
select public.apply_payment_success('wmt_r_fd17', jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
  'channel', 'card', 'paid_at', '2027-01-02T08:00:00Z', 'id', 8800000017));
select ok((select body from public.notifications where user_id = pg_temp.u('17') and title = 'Your payment arrived') like 'You''re paid up to %',
  'B: a card charged on a retry is told the payment arrived');

-- A refund on the 2nd that leaves nothing paid: due now, until 11pm on the 7th.
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
values (pg_temp.s(), pg_temp.u('14'), '88000000-0000-4000-8000-0000000000b1', 'past_due', '2026-12-31 23:00+00', '2027-01-02 08:00+00', null);
update public.subscriptions set unpaid_since = private.rules_now(), grace_ends_at = private.fee_deadline(space_id, user_id, private.rules_now())
 where user_id = pg_temp.u('14');
select is((select grace_ends_at from public.subscriptions where user_id = pg_temp.u('14')), '2027-01-07 22:00+00'::timestamptz, 'a refund: 11pm on the 5th day after');

-- The close at 11pm on the 6th: unpaid, the 6th counts by its ticks; the 7th's close is the first blocked one.
select is((select count(*)::int from private.overdue_items(pg_temp.s(), pg_temp.u('11'), '2027-01-06 22:00+00')), 0, 'at 11pm on the 6th nothing is overdue yet');
select is((select count(*)::int from private.overdue_items(pg_temp.s(), pg_temp.u('11'), '2027-01-06 22:00:01+00')), 1, 'a second after, the fee is overdue');
select is((select count(*)::int from private.overdue_items(pg_temp.s(), pg_temp.u('11'), private.lock_at(pg_temp.s(), pg_temp.u('11'), '2027-01-07'))), 1,
  'the 7th''s close is blocked');

-- A: the 7th. 20:20 the first notice is "Ticking is paused"; the next morning "still paused"; never both on one day.
select set_config('wmt.test_now', '2027-01-07 07:00+00', true);
select private.block_lapsed_memberships();
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
values ('88000000-0000-4000-8000-0000000000c1', pg_temp.s(), pg_temp.u('11'), date '2027-01-01', 'faith', 'Made-up goal', 10, 'times');
insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, must, amount, effective_from)
values (pg_temp.s(), pg_temp.u('11'), '88000000-0000-4000-8000-0000000000c1', 'Made-up task', 'daily', 'morning', true, 1, date '2027-01-01');
select private.queue_due_notifications();
select set_config('wmt.test_now', '2027-01-07 19:20+00', true);
select private.queue_due_notifications();
select is((select array_agg(title order by created_at)::text from public.notifications where user_id = pg_temp.u('11') and title like 'Ticking%'),
  '{"Ticking is paused"}', 'A: the 7th has one notice, "Ticking is paused"');
select set_config('wmt.test_now', '2027-01-08 05:00+00', true);
select private.queue_due_notifications();
select is((select array_agg(title || ' ' || dedupe_key order by title)::text from public.notifications where user_id = pg_temp.u('11') and title like 'Ticking%'),
  '{"Ticking is paused paused:2027-01-07","Ticking is still paused morning:2027-01-08"}', 'A: "still paused" comes the next morning, not on the 7th');

-- Already past due under the old rule: the later deadline, never earlier. Given more time: untouched.
select set_config('wmt.test_now', '2027-01-02 08:00+00', true);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_end, grace_ends_at, unpaid_since)
values (pg_temp.s(), pg_temp.u('15'), '88000000-0000-4000-8000-0000000000b1', 'past_due', '2026-12-31 23:00+00', '2027-01-05 23:00+00', null);
update public.subscriptions s set unpaid_since = s.grace_ends_at - interval '5 days',
       grace_ends_at = greatest(s.grace_ends_at, private.fee_deadline(s.space_id, s.user_id, s.grace_ends_at - interval '5 days'))
 where user_id = pg_temp.u('15');
select is((select grace_ends_at from public.subscriptions where user_id = pg_temp.u('15')), '2027-01-06 22:00+00'::timestamptz, 'already past due: moved later');
update public.subscriptions s set grace_ends_at = greatest(s.grace_ends_at, private.fee_deadline(s.space_id, s.user_id, s.unpaid_since))
 where user_id = pg_temp.u('15');
select is((select grace_ends_at from public.subscriptions where user_id = pg_temp.u('15')), '2027-01-06 22:00+00'::timestamptz, 'and never earlier');

-- Reviewer, #830 10:57, 1: a date that moves takes the due day with it. 18's card is refused on 1 January; she is away from
-- 2 January to the 9th; the next refusal keeps the days away and never pulls her deadline back.
select set_config('wmt.test_now', '2027-01-01 08:00+00', true);
insert into auth.users (id, email) select pg_temp.u(x), 'fd-' || x || '@example.test' from unnest(array['18','19']) x;
update public.profiles set first_name = 'Made-up ' || right(id::text, 2), time_zone = 'Africa/Lagos' where id in (pg_temp.u('18'), pg_temp.u('19'));
insert into public.memberships (space_id, user_id, role) select pg_temp.s(), pg_temp.u(x), 'member' from unnest(array['18','19']) x;
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
values (pg_temp.s(), pg_temp.u('18'), '88000000-0000-4000-8000-0000000000b1', 'active', '2026-11-30 23:00+00', '2026-12-31 23:00+00', '2026-12-31 23:00+00');
select private.renewal_missed(id, 'declined') from public.subscriptions where user_id = pg_temp.u('18');
select set_config('wmt.test_now', '2027-01-02 08:00+00', true);
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('01'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select public.deactivate_member(pg_temp.s(), pg_temp.u('18'), 'A made-up break.');
reset role;
select set_config('wmt.test_now', '2027-01-09 08:00+00', true);
set local role authenticated;
select public.reactivate_member(pg_temp.s(), pg_temp.u('18'), null);
reset role;
select set_config('request.jwt.claims', '', true);
create temp table back18 as select grace_ends_at, unpaid_since, next_charge_at from public.subscriptions where user_id = pg_temp.u('18');
select ok((select grace_ends_at > '2027-01-09 08:00+00' from back18), 'back on the 9th: her deadline moved on by the days away');
select is((select unpaid_since - '2026-12-31 23:00+00'::timestamptz from back18), (select grace_ends_at - '2027-01-06 22:00+00'::timestamptz from back18),
  'and the due day moved with it, by the same days');
select set_config('wmt.test_now', (select next_charge_at + interval '1 minute' from back18)::text, true);
select private.renewal_missed(id, 'declined') from public.subscriptions where user_id = pg_temp.u('18');
select is((select grace_ends_at from public.subscriptions where user_id = pg_temp.u('18')), (select grace_ends_at from back18),
  'refused again after coming back: the deadline is not pulled back');

-- Reviewer, #830 10:57, 2: an active membership with a due day left over from an earlier month: a refusal uses the next charge.
select set_config('wmt.test_now', '2027-01-01 08:00+00', true);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, unpaid_since)
values (pg_temp.s(), pg_temp.u('19'), '88000000-0000-4000-8000-0000000000b1', 'active', '2026-11-30 23:00+00', '2026-12-31 23:00+00', '2026-12-31 23:00+00',
        '2026-11-30 23:00+00');
select private.renewal_missed(id, 'declined') from public.subscriptions where user_id = pg_temp.u('19');
select is((select grace_ends_at from public.subscriptions where user_id = pg_temp.u('19')), '2027-01-06 22:00+00'::timestamptz,
  'active with an old due day left on the row: the deadline is from this month''s due day');
select is((select unpaid_since from public.subscriptions where user_id = pg_temp.u('19')), '2026-12-31 23:00+00'::timestamptz, 'and the old due day is replaced');

-- And a parked group: closed on 3 January, open again on the 8th. Its past-due member's due day moves as far as her deadline.
select set_config('wmt.test_now', '2027-01-03 08:00+00', true);
create temp table before12 as select grace_ends_at, unpaid_since from public.subscriptions where user_id = pg_temp.u('12');
select private.park_space(pg_temp.s());
select set_config('wmt.test_now', '2027-01-08 08:00+00', true);
select private.unpark_space(pg_temp.s());
select is((select s.unpaid_since - b.unpaid_since from public.subscriptions s, before12 b where s.user_id = pg_temp.u('12')),
          (select s.grace_ends_at - b.grace_ends_at from public.subscriptions s, before12 b where s.user_id = pg_temp.u('12')),
  'a parked group: the due day moves as far as the deadline');

select * from finish();
rollback;
