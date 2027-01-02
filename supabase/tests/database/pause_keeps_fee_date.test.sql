-- PAUSE-FEE (Muheez, 28 Dec): "Pausing does not extend your payment date." Done when:
--   * a pause of all actions made from the start date (1 January 2027) on, however it's made and however it ends, never moves
--     the fee date or the paid period, and the log says nothing moved;
--   * in the free days a pause moves their end by its length, whatever the date;
--   * a date an earlier pause had already moved stays, and only what that same pause added can go back;
--   * coming back after being deactivated still moves the date by the days away;
--   * with a start date set, a pause made before it (Lagos day) is under the old rule to its end, one made from it on isn't;
--   * a fee that falls due inside a pause is due like anyone's, and the paused days are still paused, never missed.
-- Made-up people, rolled back. 0 is the owner and admin; 1 to 9, and 20 to 29 for the start date, are members in Lagos, due on
-- 9 April unless it says otherwise.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
-- Dates below are written as timestamps, so they mean UTC, whatever time zone the server is in (CI and Supabase are in UTC).
set local timezone = 'UTC';
select plan(68);
-- The restore test runs this on a copy of a live group too: other people's renewals mustn't be claimed first. Rolls back.
update public.subscriptions set next_charge_at = null where next_charge_at is not null;

-- Pauses are saved with the real clock (created_at), so these set the start date instead of waiting for it. Long past: the rule holds.
create temp table as_shipped as select private.pause_fee_rule_from() as d;
create function pg_temp.rule_from(p date) returns void language plpgsql as $$
begin
  execute format($f$create or replace function private.pause_fee_rule_from() returns date language sql immutable set search_path = '' as $b$ select %L::date $b$ $f$, p);
end $$;
select pg_temp.rule_from('2000-01-01');

create function pg_temp.sp() returns uuid language sql as $$ select 'fee00000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.u(n int) returns uuid language sql as $$
  select (case when n < 20 then 'fee00000-0000-4000-8000-0000000000e' || n else 'fee00000-0000-4000-8000-0000000002e' || n - 20 end)::uuid $$;
create function pg_temp.at(t text) returns boolean language sql as $$ select set_config('wmt.test_now', t, true) is null $$;
insert into auth.users (id, email) select pg_temp.u(n), 'pause-fee-' || n || '@example.test' from generate_series(0, 9) n;
update public.profiles set time_zone = 'Africa/Lagos', first_name = 'Synth' || right(id::text, 1) where id::text like 'fee00000-%';
insert into public.spaces (id, slug, name, created_by) values (pg_temp.sp(), 'pause-fee', 'Pause fee', pg_temp.u(0));
insert into public.space_settings (space_id, miss_buddy_note, blocked_day_is_missed) values (pg_temp.sp(), false, true)
  on conflict (space_id) do update set miss_buddy_note = false, blocked_day_is_missed = true;
insert into public.memberships (space_id, user_id, role, created_at)
select pg_temp.sp(), pg_temp.u(n), (case n when 0 then 'owner' else 'member' end)::public.space_role, '2027-03-01 09:00+00' from generate_series(0, 9) n;
insert into public.member_plans (id, space_id, name, amount_kobo) values ('fee00000-0000-4000-8000-0000000000d1', pg_temp.sp(), 'Monthly', 500000);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select pg_temp.sp(), pg_temp.u(n), 'fee00000-0000-4000-8000-0000000000d1', 'active', '2027-03-09 10:00+00', '2027-04-09 10:00+00', '2027-04-09 10:00+00'
  from generate_series(1, 7) n;
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at) values
  (pg_temp.sp(), pg_temp.u(8), 'fee00000-0000-4000-8000-0000000000d1', 'trialing', '2027-03-20 22:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('fee00000-0000-4000-8000-0000000000b8', pg_temp.sp(), pg_temp.u(9), '2027-03-01', 'faith', 'Read every day', 30, 'days');
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from) values
  (pg_temp.sp(), pg_temp.u(9), 'fee00000-0000-4000-8000-0000000000b8', 'Read 2 pages', '2027-03-10');

create function pg_temp.act_as(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.dates(n int) returns text language sql as $$
  select concat_ws(' ', status, to_char(current_period_end at time zone 'UTC', 'DD Mon'), to_char(next_charge_at at time zone 'UTC', 'DD Mon'),
                   to_char(trial_ends_at at time zone 'UTC', 'DD Mon'))
    from public.subscriptions where user_id = pg_temp.u(n) order by created_at desc, id desc limit 1 $$;
create function pg_temp.logged(n int) returns text language sql as $$
  select coalesce(string_agg((case when action like '%moved_back' then '-' else '+' end) || (details ->> 'days'), ' ' order by action desc, (details ->> 'days')::int desc), 'nothing')
    from public.audit_log where space_id = pg_temp.sp() and actor_id = pg_temp.u(n) and action like 'subscription.pause%fee_moved%' $$;
create function pg_temp.req(n int) returns uuid language sql as $$
  select id from public.pause_requests where user_id = pg_temp.u(n) order by created_at desc, start_day desc limit 1 $$;
create function pg_temp.pause(n int, p_from date, p_to date) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(0);
  perform public.admin_create_pause(pg_temp.sp(), pg_temp.u(n), p_from, p_to, true, '{}', 'Raised on WhatsApp: a family emergency.');
  reset role;
end $$;
-- A pause made before the start date: it moves the date by its days, and the log says so.
create function pg_temp.old_pause(n int, p_from date, p_to date) returns void language plpgsql as $$
begin
  perform pg_temp.rule_from('2999-01-01');
  perform pg_temp.pause(n, p_from, p_to);
  perform pg_temp.rule_from('2000-01-01');
end $$;
create function pg_temp.end_it(n int, p_mistake boolean default false) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(0);
  perform public.admin_end_pause(pg_temp.req(n), p_mistake, 'Raised on WhatsApp: back sooner.');
  reset role;
end $$;
create function pg_temp.preview(n int) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.act_as(0);
  v := public.admin_end_pause_preview(pg_temp.req(n));
  reset role;
  return v;
end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- New pauses ---------------------------------------------------------------------------------------------------------------------
select pg_temp.at('2027-03-11 09:00+00');
select pg_temp.act_as(1);
select public.request_pause(pg_temp.sp(), '2027-03-13', '2027-03-19', true, '{}', 'Hospital stay for a small operation.');
select pg_temp.act_as(0);
select public.decide_pause_request(pg_temp.req(1), true);
reset role;
select is((select count(*)::int from public.pauses where user_id = pg_temp.u(1) and cancelled_at is null), 1, 'PAUSE-FEE-1: her request is approved, and she''s paused');
select is(pg_temp.dates(1), 'active 09 Apr 09 Apr', 'PAUSE-FEE-2: her fee date doesn''t move');
select pg_temp.act_as(1);
select public.cancel_pause_request(pg_temp.req(1));
reset role;
select is(pg_temp.dates(1) || ', ' || pg_temp.logged(1), 'active 09 Apr 09 Apr, nothing', 'PAUSE-FEE-3: she cancels it: nothing comes off, and nothing is logged as moved');

select pg_temp.pause(2, '2027-03-11', '2027-03-20');
select is(pg_temp.dates(2), 'active 09 Apr 09 Apr', 'PAUSE-FEE-4: an admin''s own pause doesn''t move it');
select pg_temp.at('2027-03-14 09:00+00');
select is(pg_temp.preview(2) ->> 'fee_now' || ' ' || (pg_temp.preview(2) -> 'end' ->> 'fee_after') || ' ' || (pg_temp.preview(2) -> 'mistake' ->> 'fee_after'),
  '2027-04-09 2027-04-09 2027-04-09', 'PAUSE-FEE-5: the sheet that ends it has no move to show, either way');
select pg_temp.end_it(2);
select is(pg_temp.dates(2) || ', ' || pg_temp.logged(2), 'active 09 Apr 09 Apr, nothing', 'PAUSE-FEE-6: ended early: the same date');
select pg_temp.pause(2, '2027-03-15', '2027-03-20');
select pg_temp.at('2027-03-17 09:00+00');
select pg_temp.end_it(2, true);
select is(pg_temp.dates(2) || ', ' || pg_temp.logged(2), 'active 09 Apr 09 Apr, nothing', 'PAUSE-FEE-7: ended as a mistake: the same date');
insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.sp(), pg_temp.u(2), '2027-04-20', '2027-04-29');
select is(pg_temp.dates(2), 'active 09 Apr 09 Apr', 'PAUSE-FEE-8: nor does a pause written any other way');

-- Pauses that had already moved a date --------------------------------------------------------------------------------------------
select pg_temp.at('2027-03-11 09:00+00');
select pg_temp.old_pause(3, '2027-03-13', '2027-03-19');
select is(pg_temp.dates(3) || ', ' || pg_temp.logged(3), 'active 16 Apr 16 Apr, +7', 'PAUSE-FEE-9: a pause from before had moved this date 7 days');
select pg_temp.pause(3, '2027-03-25', '2027-03-27');
select is(pg_temp.dates(3), 'active 16 Apr 16 Apr', 'PAUSE-FEE-10: a new pause keeps that date, and adds nothing');
select pg_temp.act_as(3);
select public.cancel_pause_request(pg_temp.req(3));
reset role;
select is(pg_temp.dates(3), 'active 16 Apr 16 Apr', 'PAUSE-FEE-11: cancelling the new one takes none of the old one''s days');
update public.pauses set cancelled_at = now() where user_id = pg_temp.u(3) and start_day = '2027-03-13';
select is(pg_temp.dates(3) || ', ' || pg_temp.logged(3), 'active 09 Apr 09 Apr, +7 -7', 'PAUSE-FEE-12: cancelling the old one takes back its own 7, once');

select pg_temp.old_pause(4, '2027-03-11', '2027-03-20');
select pg_temp.at('2027-03-14 09:00+00');
select is(pg_temp.dates(4) || ' ' || (pg_temp.preview(4) -> 'end' ->> 'fee_after'), 'active 19 Apr 19 Apr 2027-04-13',
  'PAUSE-FEE-13: an old pause of 10 days, on its 4th: the sheet says what ending it does');
select pg_temp.end_it(4);
select is(pg_temp.dates(4) || ', ' || pg_temp.logged(4), 'active 13 Apr 13 Apr, +10 +4 -10', 'PAUSE-FEE-14: the 4 days used stay on the date; the 6 that weren''t come off');
update public.pauses set cancelled_at = now() where user_id = pg_temp.u(4) and cancelled_at is null;
select is(pg_temp.dates(4), 'active 09 Apr 09 Apr', 'PAUSE-FEE-15: and the days put back know what they carry');

-- An old pause made while she owed her fee moved nothing. Paid since, ending it takes nothing: before, it took days it never gave.
select pg_temp.at('2027-03-11 09:00+00');
update public.subscriptions set status = 'past_due', grace_ends_at = '2027-03-30 22:00+00' where user_id = pg_temp.u(5);
select pg_temp.old_pause(5, '2027-03-13', '2027-03-19');
update public.subscriptions set status = 'active', grace_ends_at = null where user_id = pg_temp.u(5);
select pg_temp.at('2027-03-15 09:00+00');
select pg_temp.end_it(5);
select is(pg_temp.dates(5) || ', ' || pg_temp.logged(5), 'active 09 Apr 09 Apr, nothing', 'PAUSE-FEE-16: a pause that never moved the date takes nothing back');

-- She left and joined again: the new membership never had the old pause's days.
select pg_temp.at('2027-03-11 09:00+00');
select pg_temp.old_pause(6, '2027-03-13', '2027-03-19');
update public.subscriptions set status = 'ended', created_at = '2027-03-01' where user_id = pg_temp.u(6);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, created_at) values
  (pg_temp.sp(), pg_temp.u(6), 'fee00000-0000-4000-8000-0000000000d1', 'active', '2027-03-12', '2027-04-12', '2027-04-12', '2027-03-12');
update public.pauses set cancelled_at = now() where user_id = pg_temp.u(6);
select is(pg_temp.dates(6), 'active 12 Apr 12 Apr', 'PAUSE-FEE-17: an old pause takes nothing from a newer membership');

-- Deactivated and back: not a pause of theirs -------------------------------------------------------------------------------------
select pg_temp.act_as(0);
select public.deactivate_member(pg_temp.sp(), pg_temp.u(7), 'Away for a while, made up.');
reset role;
select pg_temp.at('2027-03-20 09:00+00');
select pg_temp.act_as(0);
select public.reactivate_member(pg_temp.sp(), pg_temp.u(7));
reset role;
select is(pg_temp.dates(7) || ', ' || pg_temp.logged(7), 'active 19 Apr 19 Apr, +10', 'PAUSE-FEE-18: back after 10 days away (11 to 20 March): the date still moves by those 10');
select is(coalesce(current_setting('wmt.days_away', true), ''), '', 'PAUSE-FEE-19: and only for that call');
select pg_temp.pause(7, '2027-03-25', '2027-03-27');
select is(pg_temp.dates(7), 'active 19 Apr 19 Apr', 'PAUSE-FEE-20: a pause after that moves nothing');
-- Away inside a pause. The total is what it was before this rule, whether or not that pause had moved the date.
insert into auth.users (id, email) select ('fee00000-0000-4000-8000-0000000001e' || n)::uuid, 'pause-fee-1' || n || '@example.test' from generate_series(1, 3) n;
update public.profiles set time_zone = 'Africa/Lagos' where id::text like 'fee00000-0000-4000-8000-0000000001e%';
create function pg_temp.away(k text, p_old boolean, p_trial boolean default false) returns text language plpgsql as $$
declare v_u uuid := ('fee00000-0000-4000-8000-0000000001e' || k)::uuid;
begin
  perform pg_temp.at('2027-03-11 09:00+00');
  insert into public.memberships (space_id, user_id, created_at) values (pg_temp.sp(), v_u, '2027-03-01 09:00+00');
  insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_end, next_charge_at, trial_ends_at)
  values (pg_temp.sp(), v_u, 'fee00000-0000-4000-8000-0000000000d1', (case when p_trial then 'trialing' else 'active' end)::public.subscription_status,
          case when not p_trial then '2027-04-09 10:00+00'::timestamptz end, case when not p_trial then '2027-04-09 10:00+00'::timestamptz end,
          case when p_trial then '2027-03-20 22:00+00'::timestamptz end);
  if p_old then perform pg_temp.rule_from('2999-01-01'); end if;
  insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.sp(), v_u, '2027-03-13', '2027-03-17');   -- 5 days
  if p_old then perform pg_temp.rule_from('2000-01-01'); end if;
  perform pg_temp.act_as(0);
  perform public.deactivate_member(pg_temp.sp(), v_u, 'Away for a while, made up.');       -- from the 11th
  perform pg_temp.at('2027-03-20 09:00+00');
  perform public.reactivate_member(pg_temp.sp(), v_u);                                     -- to the 20th: 10 days
  reset role;
  return (select to_char(coalesce(next_charge_at, trial_ends_at) at time zone 'UTC', 'DD Mon') from public.subscriptions where user_id = v_u);
end $$;
select is(pg_temp.away('1', false), '19 Apr', 'PAUSE-FEE-21: 10 days away, 5 of them in a pause that moved nothing: all 10 are kept');
select is(pg_temp.away('2', true), '19 Apr', 'PAUSE-FEE-22: 5 of them in a pause from before, which had moved them: 10 again, never 15');
select is(pg_temp.away('3', false, true), '30 Mar', 'PAUSE-FEE-23: in the free days: the free days left are kept too');
select is((select string_agg(details ->> 'days', ',' order by actor_id) from public.audit_log where space_id = pg_temp.sp() and action = 'subscription.away_days_added'), '5',
  'PAUSE-FEE-24: and the days added that way are in the log, only for the pause that had moved nothing');
update public.pauses set cancelled_at = now() where user_id::text like 'fee00000-0000-4000-8000-0000000001e%' and start_day = '2027-03-13';
select is((select string_agg(to_char(coalesce(next_charge_at, trial_ends_at) at time zone 'UTC', 'DD Mon'), ',' order by user_id) from public.subscriptions where user_id::text like 'fee00000-0000-4000-8000-0000000001e%'),
  '19 Apr,14 Apr,25 Mar', 'PAUSE-FEE-25: cancelling those pauses takes back only what a pause itself had added');

-- Free days, and a fee that falls due inside a pause ------------------------------------------------------------------------------
select pg_temp.at('2027-03-17 09:00+00');
select pg_temp.pause(8, '2027-03-18', '2027-03-27');
select is(pg_temp.dates(8) || ', ' || pg_temp.logged(8), 'trialing 30 Mar, +10', 'PAUSE-FEE-26: the free days wait for a pause, as before: they end 10 days later');
select pg_temp.at('2027-03-19 09:00+00');
select pg_temp.end_it(8);
select is(pg_temp.dates(8), 'trialing 22 Mar', 'PAUSE-FEE-27: ended on its 2nd day: the 2 used stay, the 8 come off');
update public.pauses set cancelled_at = now() where user_id = pg_temp.u(8) and cancelled_at is null;
select is(pg_temp.dates(8), 'trialing 20 Mar', 'PAUSE-FEE-28: and nothing is left behind');
-- 9 pays by transfer, due on 20 March at 11pm.
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at) values
  (pg_temp.sp(), pg_temp.u(9), 'fee00000-0000-4000-8000-0000000000d1', 'active', '2027-02-20 22:00+00', '2027-03-20 22:00+00', '2027-03-20 22:00+00');
select pg_temp.pause(9, '2027-03-19', '2027-03-27');
select pg_temp.at('2027-03-20 22:05+00');
select is((select count(*)::int from public.claim_renewals(50) c join public.subscriptions s on s.id = c.subscription_id where s.user_id = pg_temp.u(9)), 0, 'PAUSE-FEE-29: no card, so nothing is charged');
select is((select status::text from public.subscriptions where user_id = pg_temp.u(9)) || ' ' ||
  (select count(*) from public.notifications where user_id = pg_temp.u(9) and title = 'Your membership is due today'), 'past_due 1', 'PAUSE-FEE-30: the fee falls due inside the pause, and they''re told, as anyone is');
create temp table last_day as select grace_ends_at from public.subscriptions where user_id = pg_temp.u(9);
select set_config('wmt.test_now', ((select grace_ends_at from last_day) - interval '2 hours')::text, true) is null;
select private.trial_payments();
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(9) and dedupe_key like 'grace-last:%'), 1, 'PAUSE-FEE-31: and on the last day to pay');
-- FEE-DEADLINE (20270222940000) wrote the sentence this corrects. Without it there's nothing to correct yet.
select case when pg_get_functiondef('private.trial_payments()'::regprocedure) ~ 'each day until you pay is missed'
  then is((select body from public.notifications where user_id = pg_temp.u(9) and dedupe_key like 'grace-last:%'),
    'Pay ₦5,000 on your Membership page by 11pm today. If not, ticking pauses from tomorrow until you pay.', 'PAUSE-FEE-32: which doesn''t say a paused day is missed')
  else skip('FEE-DEADLINE isn''t here yet', 1) end;
select pg_temp.at('2027-03-26 22:30+00');
select is((select count(*)::int from private.overdue_items(pg_temp.sp(), pg_temp.u(9), private.rules_now())), 1, 'PAUSE-FEE-33: still unpaid on the 26th, past the deadline');
select is(private.close_member_day(pg_temp.sp(), pg_temp.u(9), '2027-03-26')::text, 'paused', 'PAUSE-FEE-34: that day is still paused: nothing missed, the streak safe');
select is((select count(*)::int from public.miss_items where member_id = pg_temp.u(9)), 0, 'PAUSE-FEE-35: and she owes no voice note for it');
select pg_temp.at('2027-03-28 22:30+00');
select is(private.close_member_day(pg_temp.sp(), pg_temp.u(9), '2027-03-28')::text, 'missed', 'PAUSE-FEE-36: the first day after the pause counts like anyone''s with an unpaid fee');

-- A renewal inside a pause.
select pg_temp.at('2027-04-05 09:00+00');
select pg_temp.pause(1, '2027-04-06', '2027-04-12');
select pg_temp.at('2027-04-09 09:55+00');
select is((select count(*)::int from public.claim_renewals(50) c join public.subscriptions s on s.id = c.subscription_id where s.user_id = pg_temp.u(1)), 0, 'PAUSE-FEE-37: not a minute early');
select is(pg_temp.dates(1), 'active 09 Apr 09 Apr', 'PAUSE-FEE-38: still due on the 9th');
insert into public.billing_customers (id, space_id, user_id, paystack_customer_code, email) values
  ('fee00000-0000-4000-8000-0000000000c0', pg_temp.sp(), pg_temp.u(1), 'CUS_pause_fee', 'pause-fee-1@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, reusable) values
  ('fee00000-0000-4000-8000-0000000000c1', pg_temp.sp(), 'fee00000-0000-4000-8000-0000000000c0', 'AUTH_pause_fee', true);
update public.subscriptions set payment_method_id = 'fee00000-0000-4000-8000-0000000000c1' where user_id = pg_temp.u(1);
select pg_temp.at('2027-04-09 10:05+00');
create temp table claimed as select s.user_id from public.claim_renewals(50) c join public.subscriptions s on s.id = c.subscription_id;
select is((select count(*)::int from claimed where user_id = pg_temp.u(1)), 1, 'PAUSE-FEE-39: a saved card is charged on that day, pause or not');

-- Who can call it, and what the database keeps ------------------------------------------------------------------------------------
select ok(not has_function_privilege('authenticated', 'private.pause_moves_fee()', 'execute') and not has_function_privilege('anon', 'private.pause_moves_fee()', 'execute'),
  'PAUSE-FEE-40: nobody can call the function themselves');
select ok(not has_function_privilege('authenticated', 'private.pause_fee_days(uuid,uuid,uuid)', 'execute')
      and not has_function_privilege('authenticated', 'private.away_days_keep_fee(uuid,uuid,date,date,uuid)', 'execute'), 'PAUSE-FEE-41: nor its two helpers');
select is((select count(*)::int from pg_trigger where tgrelid = 'public.pauses'::regclass and tgname = 'pauses_move_fee' and tgenabled = 'O'), 1, 'PAUSE-FEE-42: the same one trigger, still on');
select ok(pg_get_functiondef('private.pause_moves_fee()'::regprocedure) ~ 'for update', 'PAUSE-FEE-43: it locks the membership before it reads what the pause added');
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'private.pause_moves_fee()'::regprocedure), 'PAUSE-FEE-44: with the usual safe search path');
select ok((select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid = 'public.reactivate_member(uuid,uuid,uuid)'::regprocedure)
      and not has_function_privilege('anon', 'public.reactivate_member(uuid,uuid,uuid)', 'execute'), 'PAUSE-FEE-45: and reactivate_member keeps its own');

-- The start date itself (private.pause_fee_rule_from), counted from the real today -------------------------------------------------
select is((select d from as_shipped), '2027-01-01'::date, 'PAUSE-FEE-46: the start date is 1 January 2027');
select ok(not has_function_privilege('authenticated', 'private.pause_fee_rule_from()', 'execute') and not has_function_privilege('anon', 'private.pause_fee_rule_from()', 'execute'),
  'PAUSE-FEE-47: nobody can call it themselves');
create function pg_temp.today() returns date language sql as $$ select (now() at time zone 'Africa/Lagos')::date $$;
insert into auth.users (id, email) select ('fee00000-0000-4000-8000-0000000002e' || n)::uuid, 'pause-fee-2' || n || '@example.test' from generate_series(0, 9) n;
update public.profiles set time_zone = 'Africa/Lagos', first_name = 'Synth' where id::text like 'fee00000-0000-4000-8000-0000000002e%';
insert into public.memberships (space_id, user_id, created_at) select pg_temp.sp(), pg_temp.u(n), '2027-03-01 09:00+00' from generate_series(20, 29) n;
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, trial_ends_at)
select pg_temp.sp(), pg_temp.u(n), 'fee00000-0000-4000-8000-0000000000d1', (case n when 26 then 'trialing' else 'active' end)::public.subscription_status,
       case when n <> 26 then '2027-03-09 10:00+00'::timestamptz end, case when n <> 26 then '2027-04-09 10:00+00'::timestamptz end,
       case when n <> 26 then '2027-04-09 10:00+00'::timestamptz end, case when n = 26 then '2027-03-20 22:00+00'::timestamptz end
  from generate_series(20, 29) n;

-- A date still to come: the old rule holds.
select pg_temp.rule_from(pg_temp.today() + 5);
select pg_temp.at('2027-03-11 09:00+00');
select pg_temp.act_as(20);
select public.request_pause(pg_temp.sp(), '2027-03-13', '2027-03-19', true, '{}', 'Hospital stay for a small operation.');
select pg_temp.act_as(21);
select public.request_pause(pg_temp.sp(), '2027-03-13', '2027-03-19', true, '{}', 'Hospital stay for a small operation.');
select pg_temp.act_as(0);
select public.decide_pause_request(pg_temp.req(20), true);
reset role;
select is(pg_temp.dates(20) || ', ' || pg_temp.logged(20), 'active 16 Apr 16 Apr, +7', 'PAUSE-FEE-48: before the start date, an approved request moves the fee date by its 7 days');
select pg_temp.act_as(20);
select public.cancel_pause_request(pg_temp.req(20));
reset role;
select is(pg_temp.dates(20) || ', ' || pg_temp.logged(20), 'active 09 Apr 09 Apr, +7 -7', 'PAUSE-FEE-49: and cancelling it gives those 7 back');
select pg_temp.pause(n, '2027-03-11', '2027-03-20') from unnest(array[22, 23, 24, 25]) n;
select is(pg_temp.dates(22), 'active 19 Apr 19 Apr', 'PAUSE-FEE-50: an admin''s pause of 10 days moves it 10');
select pg_temp.at('2027-03-14 09:00+00');
select pg_temp.end_it(22);
select is(pg_temp.dates(22) || ', ' || pg_temp.logged(22), 'active 13 Apr 13 Apr, +10 +4 -10', 'PAUSE-FEE-51: ended on its 4th day: the 4 used stay, the 6 come off');
select pg_temp.pause(26, '2027-03-15', '2027-03-17');
select is(pg_temp.dates(26), 'trialing 23 Mar', 'PAUSE-FEE-52: the free days wait for a pause made before the date');

-- The date comes. What was made before it stays under the old rule to its end.
select pg_temp.rule_from(pg_temp.today());
select is((pg_temp.preview(23) ->> 'fee_now') || ' ' || (pg_temp.preview(23) -> 'end' ->> 'fee_after'), '2027-04-19 2027-04-13',
  'PAUSE-FEE-53: made before the date, ended after it: the sheet says what ending it does');
select pg_temp.end_it(23);
select is(pg_temp.dates(23) || ', ' || pg_temp.logged(23), 'active 13 Apr 13 Apr, +10 +4 -10', 'PAUSE-FEE-54: and that''s what happens: the 4 days put back still carry their own');
select pg_temp.end_it(24, true);
select is(pg_temp.dates(24), (select 'active ' || x || ' ' || x from (select to_char(date '2027-04-09' + count(*)::int, 'DD Mon') x from (select generate_series(start_day, end_day, interval '1 day')
    from public.pauses where user_id = pg_temp.u(24) and cancelled_at is null) k) y), 'PAUSE-FEE-55: ended as a mistake: the date keeps only the days still paused');
select pg_temp.pause(25, '2027-03-25', '2027-03-29');
select is(pg_temp.dates(25) || ', ' || pg_temp.logged(25), 'active 19 Apr 19 Apr, +10', 'PAUSE-FEE-56: a second pause, made from the date on, adds nothing to the first one''s 10');
update public.pauses set cancelled_at = now() where user_id = pg_temp.u(25) and start_day = '2027-03-25';
select is(pg_temp.dates(25), 'active 19 Apr 19 Apr', 'PAUSE-FEE-57: and cancelling the second takes nothing');
update public.pauses set cancelled_at = now() where user_id = pg_temp.u(25) and start_day = '2027-03-11';
select is(pg_temp.dates(25), 'active 09 Apr 09 Apr', 'PAUSE-FEE-58: cancelling the first takes its own 10');

select pg_temp.pause(26, '2027-03-19', '2027-03-20');
select is(pg_temp.dates(26), 'trialing 25 Mar', 'PAUSE-FEE-59: and for one made from the date on');

-- Asked for before the date, approved on it: made when it's approved.
select pg_temp.act_as(0);
select public.decide_pause_request(pg_temp.req(21), true);
reset role;
select is(pg_temp.dates(21) || ', ' || pg_temp.logged(21), 'active 09 Apr 09 Apr, nothing', 'PAUSE-FEE-60: a request approved from the date on moves nothing, whenever it was asked for');
select pg_temp.at('2027-03-17 09:00+00');
select pg_temp.end_it(21);
select is(pg_temp.dates(21) || ', ' || pg_temp.logged(21), 'active 09 Apr 09 Apr, nothing', 'PAUSE-FEE-61: nor does ending it early');

-- No date, or one long past: every new pause.
select pg_temp.rule_from(null);
select pg_temp.pause(29, '2027-03-25', '2027-03-27');
select is(pg_temp.dates(29), 'active 09 Apr 09 Apr', 'PAUSE-FEE-62: no date set: no new pause moves a fee date');
select pg_temp.rule_from(pg_temp.today() - 400);
select pg_temp.pause(20, '2027-03-25', '2027-03-27');
select is(pg_temp.dates(20), 'active 09 Apr 09 Apr', 'PAUSE-FEE-63: nor with one already past');

-- The day is Lagos's, to the minute.
select pg_temp.rule_from('2027-01-01');
insert into public.pauses (space_id, user_id, start_day, end_day, created_at) values (pg_temp.sp(), pg_temp.u(27), '2027-03-25', '2027-03-27', '2026-12-31 22:59:59+00');
insert into public.pauses (space_id, user_id, start_day, end_day, created_at) values (pg_temp.sp(), pg_temp.u(28), '2027-03-25', '2027-03-27', '2026-12-31 23:00:00+00');
select is(pg_temp.dates(27), 'active 12 Apr 12 Apr', 'PAUSE-FEE-64: made at 11:59pm in Lagos on 31 December: it moves the date');
select is(pg_temp.dates(28), 'active 09 Apr 09 Apr', 'PAUSE-FEE-65: made at midnight: it doesn''t');

-- Away and back moves the date by the days away, whatever the date is and whichever rule a pause inside them had.
insert into auth.users (id, email) select ('fee00000-0000-4000-8000-0000000001e' || n)::uuid, 'pause-fee-1' || n || '@example.test' from generate_series(4, 6) n;
update public.profiles set time_zone = 'Africa/Lagos' where id::text like 'fee00000-0000-4000-8000-0000000001e%';
select pg_temp.rule_from(pg_temp.today() + 5);
select is(pg_temp.away('4', false), '19 Apr', 'PAUSE-FEE-66: 10 days away, 5 in a pause made before the date: 10, never 15');
select pg_temp.rule_from(pg_temp.today());
select is(pg_temp.away('5', false), '19 Apr', 'PAUSE-FEE-67: 5 in a pause made from the date on: 10');
select is(pg_temp.away('6', true), '19 Apr', 'PAUSE-FEE-68: the date has come, and the pause had moved it: 10');

select * from finish();
rollback;
