-- MT-05: the platform console. Own rows only (mt05-*), plus a test owner for WMT; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(59);
-- The restore test runs this on a copy of a live group too, where the switch may be on. Only then is "made switched off" skipped: a fresh database still
-- checks it, because it has no people. Rolls back.
select set_config('wmt.live_on', (exists (select 1 from public.profiles) and enabled)::text, true) from public.platform_flags where key = 'platform_console';

insert into auth.users (id, email) select ('05000000-0000-4000-8000-0000000000e' || n)::uuid, 'mt05-' || n || '@example.test' from generate_series(1, 5) n;
update public.profiles set first_name = 'Synth' || right(id::text, 1), time_zone = 'Africa/Lagos', adult_confirmed_at = now() where id::text like '05000000-%';
create function pg_temp.u(n int) returns uuid language sql as $$ select ('05000000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.act_as(n int, p_aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', case when n = 0 then '{}' else json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', p_aal)::text end, true) $$;
create function pg_temp.sp() returns uuid language sql as $$ select '05000000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.at(t text) returns void language sql as $$ select set_config('wmt.test_now', t, true) $$;
-- e1 runs WMT. e2 owns the Space, e3 (Lagos) and e4 (Auckland) are in it, e5 is nobody.
update public.memberships set role = 'admin' where role = 'owner' and space_id = (select id from public.spaces where slug = 'wmt');
insert into public.memberships (space_id, user_id, role) select id, pg_temp.u(1), 'owner' from public.spaces where slug = 'wmt';
insert into public.spaces (id, slug, name, created_by, charging, asked_fee_kobo, asked_trial_days) values (pg_temp.sp(), 'mt05-one', 'Mt05 One', pg_temp.u(2), 'waiting', 300000, 7);
insert into public.space_settings (space_id, miss_buddy_note) values (pg_temp.sp(), false);
update public.profiles set time_zone = 'Pacific/Auckland' where id = pg_temp.u(4);
select pg_temp.at('2027-03-01 11:00:00+00');
insert into public.memberships (space_id, user_id, role, created_at) values
  (pg_temp.sp(), pg_temp.u(2), 'owner', '2027-03-01 08:00:00+00'), (pg_temp.sp(), pg_temp.u(3), 'member', '2027-03-01 08:00:00+00'), (pg_temp.sp(), pg_temp.u(4), 'member', '2027-03-01 08:00:00+00');

-- Off, and for WMT's owner only.
select case when current_setting('wmt.live_on') = 'true' then skip('mt05_platform_console: platform_console has been switched on since it was made', 1) else
  is((select enabled from public.platform_flags where key = 'platform_console'), false, 'MT-05: it''s made switched off') end;
update public.platform_flags set enabled = false where key = 'platform_console';
select pg_temp.act_as(1);
select throws_ok($$ select public.platform_spaces() $$, 'PT503', 'feature_paused', 'MT-05: and while it is, it can''t be opened');
select throws_ok($$ select public.platform_pause_space(pg_temp.sp(), 'testing') $$, 'PT503', 'feature_paused', 'MT-05: or used');
update public.platform_flags set enabled = true where key = 'platform_console';
select lives_ok($$ select public.platform_spaces() $$, 'MT-05: on, WMT''s owner opens it');
select pg_temp.act_as(1, 'aal1');
select throws_ok($$ select public.platform_spaces() $$, '42501', 'not_allowed', 'MT-05: but not before the second sign-in step');
select pg_temp.act_as(2);
select throws_ok($$ select public.platform_spaces() $$, '42501', 'not_allowed', 'MT-05: not a Space''s own owner');
select throws_ok($$ select public.platform_charging(pg_temp.sp(), true, 'me please') $$, '42501', 'not_allowed', 'MT-05: who can''t approve her own price');
select throws_ok($$ select public.platform_pause_space(pg_temp.sp(), 'testing') $$, '42501', 'not_allowed', 'MT-05: or pause');
select throws_ok($$ select public.platform_open_space(pg_temp.sp(), 'testing') $$, '42501', 'not_allowed', 'MT-05: or open');
select pg_temp.act_as(5);
select throws_ok($$ select public.platform_spaces() $$, '42501', 'not_allowed', 'MT-05: not a stranger');

-- The list.
select pg_temp.act_as(1);
create function pg_temp.row() returns jsonb language sql as $$ select x from jsonb_array_elements(public.platform_spaces()) x where x ->> 'slug' = 'mt05-one' $$;
select is(pg_temp.row() - array['id', 'created_at', 'plan', 'last', 'paused_at'],
  '{"name": "Mt05 One", "slug": "mt05-one", "status": "active", "is_wmt": false, "owner": {"first_name": "Synth2", "email": "mt05-2@example.test"}, "members": 3, "active_week": 0, "paying": 0, "deciding": 0, "notice_days": 30, "charging": "waiting", "fee_kobo": 0, "asked_fee_kobo": 300000, "asked_trial_days": 7}'::jsonb,
  'MT-05: each Space with its owner, counts and price');
select is(public.platform_spaces() -> 0 ->> 'slug', 'wmt', 'MT-05: WMT first');
select throws_ok($$ select public.platform_pause_space((select id from public.spaces where slug = 'wmt'), 'testing') $$, '22023', 'not_wmt', 'MT-05: WMT itself can''t be paused');
select throws_ok($$ select public.platform_pause_space(pg_temp.sp(), ' ') $$, '22023', 'reason_needed', 'MT-05: there has to be a reason');
select throws_ok($$ select public.platform_pause_space(gen_random_uuid(), 'testing') $$, 'P0001', 'not_found', 'MT-05: and a Space');

-- Its price.
select lives_ok($$ select public.platform_charging(pg_temp.sp(), false, 'Tell us more first') $$, 'MT-05: WMT can say no');
select is((select charging || ' ' || coalesce(asked_fee_kobo, 0) from public.spaces where id = pg_temp.sp()), 'off 0', 'MT-05: and the Space stays free');
select is((select title || ': ' || body from public.notifications where space_id = pg_temp.sp() and user_id = pg_temp.u(2) order by created_at desc limit 1), 'Your price wasn’t approved: Mt05 One stays free: Tell us more first.', 'MT-05: and its owner is told why');
select throws_ok($$ select public.platform_charging(pg_temp.sp(), true, 'Looks good') $$, 'P0001', 'nothing_asked', 'MT-05: nothing to approve now');
update public.spaces set charging = 'waiting', asked_fee_kobo = 300000, asked_trial_days = 7 where id = pg_temp.sp();
select lives_ok($$ select public.platform_charging(pg_temp.sp(), true, 'Looks good') $$, 'MT-05: asked again, it''s approved');
select is((select s.charging || ' ' || c.membership_fee_kobo || ' ' || c.trial_days || ' ' || p.amount_kobo from public.spaces s join public.space_settings c on c.space_id = s.id join public.member_plans p on p.space_id = s.id and p.active where s.id = pg_temp.sp()),
  'allowed 300000 7 300000', 'MT-05: and is what new members pay');

-- (What the price does to the people already in it is in mt05_price_notice.test.sql.)
delete from public.subscriptions where space_id = pg_temp.sp();
-- A week of dates to protect: Synth3 pays and has an open donation and a request for more time; Synth4 is on trial.
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
  select '05000000-0000-4000-8000-0000000000b3', pg_temp.sp(), pg_temp.u(3), id, 'active', '2027-02-12 09:00+00', '2027-03-12 09:00+00', '2027-03-12 09:00+00' from public.member_plans where space_id = pg_temp.sp() and active;
insert into public.subscriptions (id, space_id, user_id, plan_id, status, trial_ends_at)
  select '05000000-0000-4000-8000-0000000000b4', pg_temp.sp(), pg_temp.u(4), id, 'trialing', '2027-03-11 10:00+00' from public.member_plans where space_id = pg_temp.sp() and active;
select throws_ok($$ select public.platform_charging(pg_temp.sp(), false, 'Changed our mind') $$, 'P0001', 'has_paying_members', 'MT-05: charging can''t be taken back while members are paying');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values ('05000000-0000-4000-8000-0000000000c3', pg_temp.sp(), pg_temp.u(3), '2027-03-01', 'faith', 'Synthetic goal', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values ('05000000-0000-4000-8000-0000000000d3', pg_temp.sp(), pg_temp.u(3), '05000000-0000-4000-8000-0000000000c3', 'Synthetic action', '2027-03-05');
create function pg_temp.tick(p_day date) returns jsonb language sql as $$ select public.set_task_done('05000000-0000-4000-8000-0000000000d3', p_day, true, gen_random_uuid(), null) $$;
create function pg_temp.sub(n int) returns public.subscriptions language sql as $$ select x from public.subscriptions x where id = ('05000000-0000-4000-8000-0000000000b' || n)::uuid $$;
-- This Space's days only: on a copy of staging the whole job has thousands of other days to close first.
create function pg_temp.close_days() returns void language plpgsql as $$
begin
  for i in 1 .. 60 loop
    exit when private.enqueue_day_closes(private.rules_now(), 60, 500, pg_temp.sp()) = 0;
    perform private.process_day_close_batch(private.rules_now(), 500, pg_temp.sp());
  end loop;
end $$;
select pg_temp.act_as(3), pg_temp.at('2027-03-05 18:00+00');
select lives_ok($$ select pg_temp.tick('2027-03-05') $$, 'MT-05: the 5th, done');
select pg_temp.act_as(0), pg_temp.at('2027-03-06 22:30+00');
select lives_ok($$ select pg_temp.close_days() $$, 'MT-05: the 5th and 6th close');
select is((select string_agg(day || ' ' || status, ',' order by day) from public.day_results where user_id = pg_temp.u(3) and day >= '2027-03-05'), '2027-03-05 perfect,2027-03-06 missed', 'MT-05: one perfect, one missed');
select is((select string_agg(kind || ' ' || due_at at time zone 'UTC', ',') from public.miss_items where owner_id = pg_temp.u(3)), 'reflection_note 2027-03-07 08:00:00', 'MT-05: with a voice note due at 9am on the 7th');
insert into public.extension_requests (id, space_id, user_id, kind, subscription_id, reason, deadline) values ('05000000-0000-4000-8000-0000000000f3', pg_temp.sp(), pg_temp.u(3), 'renewal', '05000000-0000-4000-8000-0000000000b3', 'Synthetic reason', '2027-03-12 09:00+00');
insert into public.invites (space_id, code, role) values (pg_temp.sp(), 'mt05-code', 'member');

-- Paused at 7am on the 7th, Lagos time.
select pg_temp.act_as(1), pg_temp.at('2027-03-07 06:00+00');
select lives_ok($$ select public.platform_pause_space(pg_temp.sp(), 'Checking a report') $$, 'MT-05: paused');
select is(pg_temp.row() ->> 'status', 'suspended', 'MT-05: the list says so');
select is((select actor_id || ' ' || (details ->> 'reason') from public.audit_log where space_id = pg_temp.sp() and action = 'platform.paused'), pg_temp.u(1) || ' Checking a report', 'MT-05: the audit log says who, and why');
select is((select count(*)::int from public.notifications where space_id = pg_temp.sp() and title = 'Your group is paused'), 1, 'MT-05: its owner is told, and only its owner (OWNER-WORDS: "group")');
select throws_ok($$ select public.platform_pause_space(pg_temp.sp(), 'Again') $$, 'P0001', 'not_open', 'MT-05: it can''t be paused twice');
select pg_temp.act_as(2, 'aal1');
select is(public.why_paused(pg_temp.sp()), 'Checking a report', 'MT-05: and can read why');
select pg_temp.act_as(3);
select is(public.why_paused(pg_temp.sp()), null, 'MT-05: a member can''t');
select throws_ok($$ select pg_temp.tick('2027-03-07') $$, 'P0001', 'space_paused', 'MT-05: nothing is ticked, even from an old tab');
select pg_temp.act_as(5);
select throws_ok($$ select public.join_space('mt05-code') $$, 'P0001', 'space_closed', 'MT-05: nobody joins');
select pg_temp.act_as(0);
select throws_ok($$ select public.begin_membership_payment(pg_temp.sp(), pg_temp.u(4), 'mt05-4@example.test') $$, 'P0001', 'space_paused', 'MT-05: nobody pays');

-- Twelve days on, with the renewal, the trial, the voice note and the request all past their dates: every job runs.
select pg_temp.at('2027-03-19 06:00+00');
select is((select count(*)::int from public.claim_renewals(500) c where c.subscription_id = '05000000-0000-4000-8000-0000000000b3'), 0, 'MT-05: no card is charged');
select lives_ok($$ select private.trial_payments(), private.block_lapsed_memberships(), private.renewal_reminders(), private.expire_extension_requests(), private.expire_pardons(), private.end_cancelled_memberships(), private.close_due_days(), private.queue_due_notifications() $$, 'MT-05: the other jobs run');
select is((pg_temp.sub(3)).status || ' ' || (pg_temp.sub(4)).status, 'active trialing', 'MT-05: no membership lapses and no trial ends');
select is((select status from public.extension_requests where id = '05000000-0000-4000-8000-0000000000f3'), 'pending', 'MT-05: no request runs out');
select is((select count(*)::int from public.day_results where space_id = pg_temp.sp() and day > '2027-03-07'), 0, 'MT-05: no day is missed');
select is((select count(*)::int from public.notifications where space_id = pg_temp.sp() and user_id <> pg_temp.u(2) and created_at >= now() and (title ilike '%trial%' or title ilike '%renew%' or title ilike '%member%')), 0, 'MT-05: and nobody is chased for money');

-- Open again 13 days to the minute after it closed.
select pg_temp.act_as(1), pg_temp.at('2027-03-20 06:00+00');
select lives_ok($$ select public.platform_open_space(pg_temp.sp(), 'All fine') $$, 'MT-05: opened again');
select throws_ok($$ select public.platform_open_space(pg_temp.sp(), 'Twice') $$, 'P0001', 'not_paused', 'MT-05: once');
select is((select min(day) || ' ' || max(day) || ' ' || count(*) from public.free_days where space_id = pg_temp.sp()), '2027-03-07 2027-03-20 14', 'MT-05: the 7th to the 20th are free for everyone');
select is((select string_agg(distinct reason, ',') from public.free_days where space_id = pg_temp.sp()), 'Group paused', 'OWNER-WORDS: the free days say "Group paused"');
select is((select count(*)::int from public.notifications where space_id = pg_temp.sp() and title = 'Your group is open again'), 1, 'OWNER-WORDS: and the owner is told "Your group is open again"');
select is((pg_temp.sub(3)).next_charge_at at time zone 'UTC' || ' ' || (pg_temp.sub(3)).current_period_end at time zone 'UTC', '2027-03-25 09:00:00 2027-03-25 09:00:00', 'MT-05: the paid month is 13 days longer');
select is((pg_temp.sub(4)).trial_ends_at at time zone 'UTC', '2027-03-24 10:00:00'::timestamp, 'MT-05: so is the trial');
select is((select due_at at time zone 'UTC' from public.miss_items where owner_id = pg_temp.u(3)), '2027-03-20 08:00:00'::timestamp, 'MT-05: the voice note has the same two hours left');
select is((select status || ' ' || deadline at time zone 'UTC' from public.extension_requests where id = '05000000-0000-4000-8000-0000000000f3'), 'pending 2027-03-25 09:00:00', 'MT-05: the request is still waiting, with its time back');
select pg_temp.act_as(3);
select lives_ok($$ select pg_temp.tick('2027-03-20') $$, 'MT-05: she can tick again');
select pg_temp.act_as(0), pg_temp.at('2027-03-20 22:30+00');
select lives_ok($$ select pg_temp.close_days() $$, 'MT-05: the days catch up');
select is((select string_agg(distinct status::text, ',') || ' ' || count(*) from public.day_results where user_id = pg_temp.u(3) and day between '2027-03-07' and '2027-03-20'), 'free 14', 'MT-05: every one of them free');
select is((select count(*)::int from public.miss_items where owner_id = pg_temp.u(3)), 1, 'MT-05: and nothing new is owed');

-- A payment that was already on its way when the Space closed.
select pg_temp.act_as(1), pg_temp.at('2027-03-21 06:00+00');
select public.platform_pause_space(pg_temp.sp(), 'Once more');
update public.subscriptions set next_charge_at = '2027-04-25 09:00+00', current_period_end = '2027-04-25 09:00+00' where id = '05000000-0000-4000-8000-0000000000b3';
select pg_temp.at('2027-03-22 06:00+00');
select public.platform_open_space(pg_temp.sp(), 'And open');
select is((pg_temp.sub(3)).next_charge_at at time zone 'UTC', '2027-04-26 09:00:00'::timestamp, 'MT-05: keeps its new date, a day later');
select is((pg_temp.sub(4)).trial_ends_at at time zone 'UTC', '2027-03-25 10:00:00'::timestamp, 'MT-05: and the parked ones come back');
select is((select count(*)::int from public.subscriptions where space_id = pg_temp.sp() and greatest(trial_ends_at, next_charge_at, grace_ends_at) > '2030-01-01'), 0, 'MT-05: nothing is left parked');
-- The rest of the app never notices: other Spaces' writes, and WMT's, go on.
select ok((select count(*) >= 18 from pg_trigger where tgname = 'a_space_paused'), 'MT-05: every table a member writes a day, a post or a payment to is covered');
select * from finish();
rollback;
