-- DEACTIVATE (Muheez, 22 Dec; Reviewer's nine rules, #27 08:15). Synthetic people: owner O, admins A and A2, members
-- M (paid, card, buddy B, family Ihsan), T (on trial, away 40 days), P (a pause already booked), D (past due), C (has
-- cancelled), G (a renewal going through). Everyone in UTC, locks at 23:00. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(65);
-- The restore test runs this on a copy of a live group too: other people's renewals mustn't be claimed first. Rolls back.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;
create or replace function private.pause_fee_rule_from() returns date language sql immutable set search_path = '' as $r$ select date '2000-01-01' $r$;  -- PAUSE-FEE: made from the start date on: a pause doesn't move a fee date
-- PAUSED-DAYS: this file needs several days owed in a row, so its days closed before that rule began.
update private.rule_dates set starts_at = 'infinity' where rule = 'paused_days_add_nothing';

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('dea00000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid $$;
create function pg_temp.at(p text) returns void language sql as $$ select set_config('wmt.test_now', p, true) $$;
create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.off(p text, p_reason text default 'Asked for a break until Ramadan.') returns void language sql as $$
  select public.deactivate_member(pg_temp.u('a0'), pg_temp.u(p), p_reason) $$;
create function pg_temp.back(p text, p_family text default null) returns void language sql as $$
  select public.reactivate_member(pg_temp.u('a0'), pg_temp.u(p), case when p_family is not null then pg_temp.u(p_family) end) $$;
create function pg_temp.sub(p text) returns public.subscriptions language sql as $$
  select s from public.subscriptions s where s.user_id = pg_temp.u(p) order by s.created_at desc limit 1 $$;
create function pg_temp.items(p text) returns integer language sql as $$
  select count(*)::int from public.miss_items where owner_id = pg_temp.u(p) and status <> 'void' $$;
-- The day-close job takes at most 200 days a run, so on a copy of staging, with its long queue, a few runs may never reach
-- these people. Close this group's own days, all of them, as f20 and 10_day_engine do.
create function pg_temp.close_days() returns void language plpgsql as $$
declare r jsonb;
begin
  for i in 1..61 loop
    perform private.enqueue_day_closes(private.rules_now(), 60, 500, pg_temp.u('a0'));
    r := private.process_day_close_batch(private.rules_now(), 500, pg_temp.u('a0'));
    if (r->>'failed')::int <> 0 then raise exception 'a day failed to close: %', r; end if;
    if (r->>'closed')::int = 0 and (r->>'skipped')::int = 0 then return; end if;
  end loop;
  raise exception 'days still waiting after 61 passes';
end $$;
create function pg_temp.days(p text, p_from date, p_to date) returns text language sql as $$
  select string_agg(distinct status::text, ',') || ':' || count(*) from public.day_results where user_id = pg_temp.u(p) and day between p_from and p_to $$;

-- e0 O, e1 A, e2 A2, e3 M, e4 B, e5 T, e6 P, e7 D, e8 C, e9 G.
insert into auth.users (id, email) select pg_temp.u('e' || n), 'dea-' || n || '@example.test' from generate_series(0, 9) n;
update public.profiles set time_zone = 'UTC', gender = 'sister', first_name = 'Dea ' || right(id::text, 1) where id::text like 'dea00000-%';
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'deactivate', 'Deactivate');
insert into public.space_settings (space_id) values (pg_temp.u('a0')) on conflict do nothing;
update public.space_settings set miss_pledge_kobo = 500000 where space_id = pg_temp.u('a0');
insert into public.memberships (space_id, user_id, created_at, role)
select pg_temp.u('a0'), pg_temp.u('e' || n), '2027-03-01 08:00+00', (case n when 0 then 'owner' when 1 then 'admin' when 2 then 'admin' else 'member' end)::public.space_role
  from generate_series(0, 9) n;
insert into public.member_plans (id, space_id, name, amount_kobo) values (pg_temp.u('b0'), pg_temp.u('a0'), 'Monthly', 500000);
insert into public.billing_customers (id, space_id, user_id, email) select pg_temp.u('c' || n), pg_temp.u('a0'), pg_temp.u('e' || n), 'dea-' || n || '@example.test' from (values (3), (9)) v (n);
insert into public.payment_methods (id, space_id, customer_id, authorization_code, channel, reusable, is_default)
select pg_temp.u('d' || n), pg_temp.u('a0'), pg_temp.u('c' || n), 'AUTH_dea' || n, 'card', true, true from (values (3), (9)) v (n);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, trial_ends_at, grace_ends_at, payment_method_id, cancelled_at) values
  (pg_temp.u('a0'), pg_temp.u('e3'), pg_temp.u('b0'), 'active', '2027-03-01 09:00+00', '2027-03-15 09:00+00', '2027-03-15 09:00+00', null, null, pg_temp.u('d3'), null),
  (pg_temp.u('a0'), pg_temp.u('e5'), pg_temp.u('b0'), 'trialing', null, null, null, '2027-03-14 23:00+00', null, null, null),
  (pg_temp.u('a0'), pg_temp.u('e6'), pg_temp.u('b0'), 'active', '2027-03-01 09:00+00', '2027-03-25 09:00+00', '2027-03-25 09:00+00', null, null, null, null),
  (pg_temp.u('a0'), pg_temp.u('e7'), pg_temp.u('b0'), 'past_due', '2027-02-08 09:00+00', '2027-03-08 09:00+00', null, null, '2027-03-13 09:00+00', null, null),
  (pg_temp.u('a0'), pg_temp.u('e8'), pg_temp.u('b0'), 'cancelled', '2027-03-01 09:00+00', '2027-03-30 09:00+00', null, null, null, null, '2027-03-05 09:00+00'),
  (pg_temp.u('a0'), pg_temp.u('e9'), pg_temp.u('b0'), 'active', '2027-03-01 09:00+00', '2027-03-28 09:00+00', '2027-03-28 09:00+00', null, null, pg_temp.u('d9'), null);
insert into public.membership_exits (space_id, user_id, subscription_id, cancelled_at, access_until, in_trial, days_remaining, amount_kobo, voice_notes)
select pg_temp.u('a0'), pg_temp.u('e8'), id, '2027-03-05 09:00+00', '2027-03-30 09:00+00', false, 20, 0, 0 from public.subscriptions where user_id = pg_temp.u('e8');
insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status, created_at)
values (pg_temp.u('a0'), pg_temp.u('e9'), 'wmt_rdea9', 500000, 'NGN', 'membership', 'pending', '2027-03-11 08:00+00');
insert into public.buddy_families (id, space_id, name) values (pg_temp.u('f1'), pg_temp.u('a0'), 'Ihsan'), (pg_temp.u('f2'), pg_temp.u('a0'), 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) select pg_temp.u('a0'), pg_temp.u('f1'), pg_temp.u('e' || n), '2027-03-01' from (values (3), (4)) v (n);
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values (pg_temp.u('a0'), pg_temp.u('f1'), pg_temp.u('e3'), pg_temp.u('e4'), 'buddy', '2027-03-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select pg_temp.u('90' || n), pg_temp.u('a0'), pg_temp.u('e' || n), '2027-03-01', 'faith', 'Read', 30, 'days' from generate_series(3, 7) n;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select pg_temp.u('80' || n), pg_temp.u('a0'), pg_temp.u('e' || n), pg_temp.u('90' || n), 'Read a page', '2027-03-01' from generate_series(3, 7) n;
-- 1 to 8 March closed as met for the five; M missed the 9th, so she and B owe for it. M's 10th is still open.
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
select pg_temp.u('a0'), pg_temp.u('e' || n), d::date, 'met', 1, 1, 100, false, false
  from generate_series(3, 7) n, generate_series('2027-03-01'::date, '2027-03-08', '1 day') d;
select pg_temp.at('2027-03-09 23:30+00');
select private.close_member_day(pg_temp.u('a0'), pg_temp.u('e3'), '2027-03-09');
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
select pg_temp.u('a0'), pg_temp.u('e' || n), d::date, 'met', 1, 1, 100, false, false from generate_series(4, 7) n, generate_series('2027-03-09'::date, '2027-03-10', '1 day') d;
select private.refresh_streak(pg_temp.u('a0'), pg_temp.u('e5'));
insert into public.leave_days (space_id, user_id, day) values (pg_temp.u('a0'), pg_temp.u('e3'), '2027-03-16');
insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.u('a0'), pg_temp.u('e6'), '2027-03-12', '2027-03-14');
insert into public.invites (code, space_id, created_by) values ('dea-link', pg_temp.u('a0'), pg_temp.u('e0'));
-- The way in at launch: the season is open and she has saved her place, so only being away stops her.
update public.space_settings set open_seasons = array_append(open_seasons, '2098') where space_id = pg_temp.u('a0');
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus)
select pg_temp.u('a0'), '2098', 'Test', lower(email), '+2348012345678', array['Study'] from auth.users where id = pg_temp.u('e3');
create temp table before as select pg_temp.items('e3') as m_items, pg_temp.items('e4') as b_items, (pg_temp.sub('e6')).next_charge_at as p_charge,
  (select streak from public.member_stats where user_id = pg_temp.u('e3')) as m_streak;
grant select on before to authenticated;

-- Who may ------------------------------------------------------------------------------------------------------------------
select pg_temp.at('2027-03-11 10:00+00');
select pg_temp.act_as('e4');
select throws_ok($$ select pg_temp.off('e3') $$, '42501', 'not_allowed', 'DEACTIVATE-1: a member can''t');
-- OWNER-ONLY (800000): deactivating and reactivating are the owner's.
select pg_temp.act_as('e1');
select throws_ok($$ select pg_temp.off('e3') $$, '42501', 'not_allowed', 'DEACTIVATE-2: an admin can''t (OWNER-ONLY)');
select throws_ok($$ select pg_temp.off('e0') $$, '42501', 'not_allowed', 'DEACTIVATE-3: nor deactivate the owner');
select throws_ok($$ select pg_temp.off('e2') $$, '42501', 'not_allowed', 'DEACTIVATE-4: nor an admin');
select pg_temp.act_as('e0');
select throws_ok($$ select pg_temp.off('e0') $$, 'P0001', 'yourself', 'DEACTIVATE-3b: nobody deactivates themselves');
select throws_ok($$ select pg_temp.off('e3', 'quiet') $$, '22023', 'reason_too_short', 'DEACTIVATE-5: a reason is needed');
select throws_ok($$ select pg_temp.off('e9') $$, 'P0001', 'payment_in_progress', 'DEACTIVATE-6: not while a payment is going through');
select throws_ok($$ select pg_temp.off('e8') $$, 'P0001', 'already_leaving', 'DEACTIVATE-7: a member who cancelled leaves on their own date');
select throws_ok($$ update public.memberships set status = 'deactivated' where user_id = pg_temp.u('e3') $$, '42501', null,
  'DEACTIVATE-8: not through the API directly, which would skip all this');
select lives_ok($$ select pg_temp.off('e2') $$, 'DEACTIVATE-9: the owner can deactivate an admin');
select pg_temp.act_as('e1');
select throws_ok($$ select pg_temp.back('e2') $$, '42501', 'not_allowed', 'DEACTIVATE-10: and only the owner brings an admin back');
select pg_temp.act_as('e0');

-- M goes on 11 March at 10:00: the 10th has locked, so it closes; the 11th never does -----------------------------------------
select lives_ok($$ select pg_temp.off('e3') $$, 'DEACTIVATE-11: the owner deactivates a member');
select throws_ok($$ select pg_temp.off('e3') $$, 'P0001', 'not_a_member', 'DEACTIVATE-12: once');
select pg_temp.off('e5'), pg_temp.off('e6'), pg_temp.off('e7');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select status::text from public.day_results where user_id = pg_temp.u('e3') and day = '2027-03-10'), 'missed', 'DEACTIVATE-13: a day already locked closes as it would have');
select is((select from_day from public.member_deactivations where user_id = pg_temp.u('e3')), '2027-03-11'::date, 'DEACTIVATE-14: the open day is the first that doesn''t count');
select is((pg_temp.sub('e3')).status::text, 'paused', 'DEACTIVATE-15: the subscription is frozen');
select is((select left_on from public.buddy_family_members where user_id = pg_temp.u('e3')), '2027-03-11'::date, 'DEACTIVATE-16: out of the family from today');
select is(private.current_buddy(pg_temp.u('a0'), pg_temp.u('e4')), null, 'DEACTIVATE-17: the buddy is free to be paired again');
select results_eq($$ select title || '|' || body from public.notifications where user_id = pg_temp.u('e4') and dedupe_key like 'pair-ended:%' $$,
  $$ values ('Your buddy pair has ended|Speak to an admin if you have a question about your next buddy.'::text) $$, 'DEACTIVATE-18: the buddy is told only that the pair has ended');
select is((select count(*)::int from public.audit_log where action = 'membership.deactivated' and target_id = pg_temp.u('e3') and actor_id = pg_temp.u('e0')
             and details ->> 'reason' = 'Asked for a break until Ramadan.'), 1, 'DEACTIVATE-19: audited, with the reason');
create temp table t_items as select pg_temp.items('e5') as n;
create temp table owed as select pg_temp.items('e3') as m, pg_temp.items('e4') as b;

-- While away: 10 days --------------------------------------------------------------------------------------------------------
select pg_temp.act_as('e3');
select is(private.is_member(pg_temp.u('a0')), false, 'DEACTIVATE-20: nothing in the group opens');
select is(public.my_deactivated_spaces() -> 0 ->> 'name', 'Deactivate', 'DEACTIVATE-21: they can see which group it was');
select throws_ok($$ select public.join_space('dea-link') $$, 'P0001', 'deactivated', 'DEACTIVATE-22: an invite link doesn''t let them back in');
select throws_ok($$ select public.join_open_season('2098') $$, 'P0001', 'deactivated', 'DEACTIVATE-22b: nor does joining WMT for the season');
select is(jsonb_array_length(public.my_deactivated_spaces()), 1, 'DEACTIVATE-22c: trying changes nothing');
select is(jsonb_array_length(public.export_my_data() -> 'day_results') > 0, true, 'DEACTIVATE-23: they can still download their data');
select is((select count(*)::int from public.member_deactivations), 0, 'DEACTIVATE-24: a member can''t read the table');
reset role;
select set_config('request.jwt.claims', '', true);
-- P: a pause already booked for 12 to 14 March; away 11 to 15 March ---------------------------------------------------------------
select pg_temp.act_as('e0');
select pg_temp.at('2027-03-15 12:00+00');
select pg_temp.back('e6');
select pg_temp.back('e7');
reset role;
select set_config('request.jwt.claims', '', true);
select is((select string_agg(start_day || '/' || end_day, ' ' order by start_day) from public.pauses where user_id = pg_temp.u('e6') and cancelled_at is null),
  '2027-03-11/2027-03-11 2027-03-12/2027-03-14 2027-03-15/2027-03-15', 'DEACTIVATE-54: the pause already booked is kept as it was');
select is((pg_temp.sub('e6')).next_charge_at, (select p_charge from before) + interval '5 days', 'DEACTIVATE-55: all 5 days away move the renewal, the 3 inside the pause too (PAUSE-FEE: the pause itself had moved nothing)');
select is((pg_temp.sub('e7')).status::text || ' ' || (pg_temp.sub('e7')).grace_ends_at::date, 'past_due 2027-03-18', 'DEACTIVATE-56: someone past due keeps the days of grace they had left');

-- Off and on again the same day changes nothing but the day itself ----------------------------------------------------------------
select pg_temp.at('2027-03-16 10:00+00');
select pg_temp.act_as('e0');
select pg_temp.off('e6');
select pg_temp.back('e6');
reset role;
select set_config('request.jwt.claims', '', true);
select is((pg_temp.sub('e6')).next_charge_at, (select p_charge from before) + interval '6 days', 'DEACTIVATE-57: off and on the same day moves it by that one day');
insert into auth.users (id, email) select pg_temp.u('70' || lpad(n::text, 2, '0')), 'dea-f' || n || '@example.test' from generate_series(1, 10) n;
insert into public.buddy_families (id, space_id, name) values (pg_temp.u('f3'), pg_temp.u('a0'), 'Full');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) select pg_temp.u('a0'), pg_temp.u('f3'), pg_temp.u('70' || lpad(n::text, 2, '0')), '2027-03-01' from generate_series(1, 10) n;
select pg_temp.act_as('e0');
select pg_temp.off('e6');
select throws_ok($$ select pg_temp.back('e6', 'f3') $$, 'P0001', 'family_full', 'DEACTIVATE-58: not into a full family');
select is((select m ->> 'status' || ' ' || (m ->> 'membership_status') from jsonb_array_elements(public.admin_members(pg_temp.u('a0'))) m where m ->> 'user_id' = pg_temp.u('e6')::text),
  'inactive deactivated', 'DEACTIVATE-59: the Inactive filter finds them');
select is((select count(*)::int from public.member_deactivations where user_id = pg_temp.u('e6')), 3, 'DEACTIVATE-60: admins can read the history');

reset role;
select set_config('request.jwt.claims', '', true);
create temp table told as select count(*) as n from public.notifications where user_id = pg_temp.u('e3');
select pg_temp.at('2027-03-16 12:00+00');
select private.queue_due_notifications(), private.renewal_reminders(), private.trial_payments(), private.block_lapsed_memberships();
select is((select count(*)::int from public.claim_renewals(50) r join public.subscriptions s on s.id = r.subscription_id where s.user_id = pg_temp.u('e3')), 0,
  'DEACTIVATE-25: the card isn''t charged, though the renewal date has passed');
update public.subscriptions set status = 'active' where user_id = pg_temp.u('e3');
select is((select count(*)::int from public.claim_renewals(50) r join public.subscriptions s on s.id = r.subscription_id where s.user_id = pg_temp.u('e3')), 0,
  'DEACTIVATE-26: even if a late payment had made the subscription active again');
update public.subscriptions set status = 'paused' where user_id = pg_temp.u('e3');
select pg_temp.close_days();
select is((select count(*)::int from public.day_results where user_id = pg_temp.u('e3') and day > '2027-03-10'), 0, 'DEACTIVATE-27: no day closes');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u('e3')), (select n::int from told), 'DEACTIVATE-28: nothing is sent to them');
select private.queue_notification(pg_temp.u('a0'), pg_temp.u('e3'), 'system', 'Hello', 'Anything', '/today', 'any:1', true);
select is((select count(*)::int from public.notifications where user_id = pg_temp.u('e3')), (select n::int from told), 'DEACTIVATE-29: not even an urgent notice');
select private.sync_miss_items(pg_temp.u('a0'), pg_temp.u('e4'), '2027-03-09', true, pg_temp.u('e3'));
select is(pg_temp.items('e3'), (select m from owed), 'DEACTIVATE-30: nothing new is owed, even for a buddy''s day that closed late');

-- M is back on 21 March at 20:00, into the old family ---------------------------------------------------------------------------
select pg_temp.at('2027-03-21 20:00+00');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select pg_temp.u('a0'), pg_temp.u('f2'), pg_temp.u('e' || n), '2027-03-01' from (values (5), (6)) v (n);
select pg_temp.act_as('e4');
select throws_ok($$ select pg_temp.back('e3') $$, '42501', 'not_allowed', 'DEACTIVATE-31: a member can''t bring anyone back');
select pg_temp.act_as('e0');
select throws_ok($$ select pg_temp.back('e3', 'ff') $$, 'P0001', 'family_not_found', 'DEACTIVATE-32: only into a family of this group');
select lives_ok($$ select pg_temp.back('e3', 'f1') $$, 'DEACTIVATE-33: the owner reactivates them');
select throws_ok($$ select pg_temp.back('e3') $$, 'P0001', 'not_deactivated', 'DEACTIVATE-34: once');
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.days('e3', '2027-03-11', '2027-03-20'), 'paused:10', 'DEACTIVATE-35: the ten days away are neutral');
select is((select status from public.subscriptions where user_id = pg_temp.u('e3'))::text, 'active', 'DEACTIVATE-36: the subscription is as it was');
select is((pg_temp.sub('e3')).next_charge_at, '2027-03-26 09:00+00'::timestamptz, 'DEACTIVATE-37: and renews 11 days later: the days left are kept');
select is((select count(*)::int from public.leave_days where user_id = pg_temp.u('e3') and status = 'booked'), 0, 'DEACTIVATE-38: leave booked for those days is given back');
select is((select joined_on from public.buddy_family_members where user_id = pg_temp.u('e3') and left_on is null), '2027-03-22'::date, 'DEACTIVATE-39: back in the family from tomorrow');
select is(pg_temp.items('e3'), (select m from owed), 'DEACTIVATE-40: what they owed is neither cleared nor added to');
select is((select max(due_at) from public.miss_items where owner_id = pg_temp.u('e3') and member_id = pg_temp.u('e3') and day = '2027-03-10' and kind = 'donation'),
  '2027-03-13 23:00+00'::timestamptz + interval '11 days', 'DEACTIVATE-41: a deadline that hadn''t passed keeps the time it had left');
select is((select due_at from public.miss_items where owner_id = pg_temp.u('e3') and day = '2027-03-09' and kind = 'reflection_note'),
  '2027-03-10 09:00+00'::timestamptz, 'DEACTIVATE-42: one already overdue is still overdue');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u('e3') and dedupe_key like 'reactivated:%'), 1, 'DEACTIVATE-43: they''re told their days count from tomorrow');
select pg_temp.at('2027-03-22 06:00+00');
select pg_temp.close_days();
select is((select status::text from public.day_results where user_id = pg_temp.u('e3') and day = '2027-03-21'), 'paused', 'DEACTIVATE-44: the day they came back is neutral too');
select is((select count(*)::int from public.day_results where user_id = pg_temp.u('e3') and day > '2027-03-21'), 0, 'DEACTIVATE-45: and the next one is open');
select pg_temp.at('2027-03-27 08:00+00');
select is((select count(*)::int from public.claim_renewals(50) r join public.subscriptions s on s.id = r.subscription_id where s.user_id = pg_temp.u('e3')), 1,
  'DEACTIVATE-46: the renewal then goes ahead on its new date');

-- T: on trial with 4 days left, away 40 days (past the 30-day limit of one pause) ------------------------------------------------
select pg_temp.at('2027-04-20 09:00+00');
reset role;
select set_config('request.jwt.claims', '', true);
select private.trial_payments(), private.block_lapsed_memberships(), pg_temp.close_days();
select is((pg_temp.sub('e5')).status::text, 'paused', 'DEACTIVATE-47: a trial doesn''t run out while they''re away');
select pg_temp.act_as('e0');
select pg_temp.back('e5');
reset role;
select set_config('request.jwt.claims', '', true);
select is(pg_temp.days('e5', '2027-03-11', '2027-04-19'), 'paused:40', 'DEACTIVATE-48: forty days away make no missed day');
select pg_temp.close_days();
select is((select count(*)::int from public.day_results where user_id = pg_temp.u('e5') and status = 'missed'), 0, 'DEACTIVATE-49: nor after the day-close job has run');
select is(pg_temp.items('e5'), (select n from t_items), 'DEACTIVATE-50: no voice notes or donations are owed');
select is((select streak from public.member_stats where user_id = pg_temp.u('e5')), 10, 'DEACTIVATE-51: the streak is kept');
select is((pg_temp.sub('e5')).trial_ends_at, '2027-04-24 23:00+00'::timestamptz, 'DEACTIVATE-52: the trial days left are kept');
select is((select string_agg((end_day - start_day + 1)::text, ',' order by start_day) from public.pauses where user_id = pg_temp.u('e5')), '30,11', 'DEACTIVATE-53: kept as two pauses');

reset role;
select ok(not has_function_privilege('anon', 'public.deactivate_member(uuid, uuid, text)', 'execute')
      and not has_function_privilege('anon', 'public.reactivate_member(uuid, uuid, uuid)', 'execute')
      and not has_function_privilege('anon', 'public.my_deactivated_spaces()', 'execute'), 'DEACTIVATE-61: signed-out visitors can''t call any of it');
select ok(not has_table_privilege('authenticated', 'public.member_deactivations', 'insert,update,delete'), 'DEACTIVATE-62: nobody writes the table directly');
select * from finish();
rollback;
