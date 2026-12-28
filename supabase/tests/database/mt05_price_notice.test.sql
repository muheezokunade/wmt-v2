-- MT-05 (Muheez, #27, 17 Dec): a free Space gets a price. The people already in it have 30 days to choose, with free
-- access, and are never charged without paying themselves. New joiners pay. Own rows only (mt05n-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(43);

insert into auth.users (id, email) select ('05a00000-0000-4000-8000-0000000000e' || n)::uuid, 'mt05n-' || n || '@example.test' from generate_series(1, 9) n;
update public.profiles set first_name = 'Synth' || right(id::text, 1), time_zone = 'Africa/Lagos', adult_confirmed_at = now() where id::text like '05a00000-%';
create function pg_temp.u(n int) returns uuid language sql as $$ select ('05a00000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', case when n = 0 then '{}' else json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text end, true) $$;
create function pg_temp.at(t text) returns void language sql as $$ select set_config('wmt.test_now', t, true) $$;
create function pg_temp.sp() returns uuid language sql as $$ select '05a00000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.sub(n int) returns text language sql as $$
  select coalesce((select status || case when under_notice then ' notice' else '' end from public.subscriptions where space_id = pg_temp.sp() and user_id = pg_temp.u(n) order by created_at desc, status not in ('ended', 'cancelled') desc limit 1), 'none') $$;
create function pg_temp.told(n int) returns text language sql as $$
  select coalesce(string_agg(title, ' | ' order by title), '') from public.notifications where space_id = pg_temp.sp() and user_id = pg_temp.u(n) $$;
create function pg_temp.tick(n int, p_day date) returns text language plpgsql as $$
begin
  perform pg_temp.act_as(n);
  perform public.set_task_done(('05a00000-0000-4000-8000-0000000000d' || n)::uuid, p_day, true, gen_random_uuid(), null);
  perform pg_temp.act_as(0);
  return 'ticked';
exception when others then perform pg_temp.act_as(0); return sqlerrm; end $$;
create function pg_temp.joins(n int) returns void language plpgsql as $$
begin
  -- RULES-FIRST: they accepted the rules in an earlier stay, so today counts.
  insert into public.covenant_acceptances (space_id, user_id, version, accepted_at) values (pg_temp.sp(), pg_temp.u(n), 'old', '2027-01-01');
  perform pg_temp.act_as(n); perform public.join_space('mt05n-code'); perform pg_temp.act_as(0); end $$;
create function pg_temp.jobs() returns void language plpgsql as $$
begin perform private.trial_payments(); perform private.block_lapsed_memberships(); perform private.renewal_reminders(); perform private.end_cancelled_memberships(); end $$;

-- e1 runs WMT. e2 owns a free Space and e3 is its admin; e4, e5 and e6 are its members.
update public.memberships set role = 'admin' where role = 'owner' and space_id = (select id from public.spaces where slug = 'wmt');
insert into public.memberships (space_id, user_id, role) select id, pg_temp.u(1), 'owner' from public.spaces where slug = 'wmt';
select pg_temp.at('2027-03-01 11:00+00');
insert into public.spaces (id, slug, name, charging, asked_fee_kobo, asked_trial_days) values (pg_temp.sp(), 'mt05n-one', 'Mt05n Circle', 'waiting', 300000, 0);
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note) values (pg_temp.sp(), false, false);
insert into public.memberships (space_id, user_id, role) select pg_temp.sp(), pg_temp.u(n), (case n when 2 then 'owner' when 3 then 'admin' else 'member' end)::public.space_role from generate_series(2, 6) n;
insert into public.invites (space_id, code, role) values (pg_temp.sp(), 'mt05n-code', 'member');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
  select ('05a00000-0000-4000-8000-0000000000c' || n)::uuid, pg_temp.sp(), pg_temp.u(n), '2027-03-01', 'faith', 'Synthetic goal', 30, 'days' from generate_series(4, 9) n;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
  select ('05a00000-0000-4000-8000-0000000000d' || n)::uuid, pg_temp.sp(), pg_temp.u(n), ('05a00000-0000-4000-8000-0000000000c' || n)::uuid, 'Synthetic action', '2027-03-01' from generate_series(4, 9) n;
update public.platform_flags set enabled = true where key = 'platform_console';
select is(pg_temp.tick(4, '2027-03-01'), 'ticked', 'MT-05: while it''s free, a member ticks');
select is(pg_temp.sub(4), 'none', 'MT-05: with nothing to pay');

-- The price is approved, with no free trial.
select pg_temp.act_as(1);
select lives_ok($$ select public.platform_charging(pg_temp.sp(), true, 'Spoke to the owner') $$, 'MT-05: the price is approved');
select is((select x ->> 'deciding' || ' of ' || (x ->> 'members') || ', ' || (x ->> 'paying') || ' paying, ' || (x ->> 'notice_days') || ' days' from jsonb_array_elements(public.platform_spaces()) x where x ->> 'slug' = 'mt05n-one'), '3 of 5, 0 paying, 30 days', 'MT-05: the console counts who is deciding');
select pg_temp.act_as(0);
select is(pg_temp.sub(4) || ', ' || pg_temp.sub(5) || ', ' || pg_temp.sub(6), 'trialing notice, trialing notice, trialing notice', 'MT-05: everyone already in it is under notice');
select ok((select takes_donations from public.spaces where id = pg_temp.sp()), 'MT-05: with a price, its owner may turn donations on');
select is(pg_temp.sub(2) || ', ' || pg_temp.sub(3), 'none, none', 'MT-05: its owner and admin never pay');
select is((select distinct trial_ends_at at time zone 'UTC' from public.subscriptions where space_id = pg_temp.sp()), '2027-03-31 22:00:00'::timestamp, 'MT-05: 30 days, to that day''s lock');
select is((select title || ': ' || body from public.notifications where space_id = pg_temp.sp() and user_id = pg_temp.u(4)),
  'Mt05n Circle is getting a price: It’s ₦3,000 a month after Wednesday 31 March. It’s free for you until then. Pay or leave from Membership: you’re never charged unless you pay.', 'MT-05: they''re told at the start');
select is((select count(*)::int from public.payments where space_id = pg_temp.sp()) + (select count(*)::int from public.invoices where space_id = pg_temp.sp()), 0, 'MT-05: nobody is charged');

-- During the notice.
select pg_temp.at('2027-03-20 11:00+00');
select lives_ok($$ select pg_temp.jobs() $$, 'MT-05: 19 days in, the jobs run');
select is(pg_temp.tick(4, '2027-03-20'), 'ticked', 'MT-05: she still ticks');
select is(pg_temp.told(4), 'Mt05n Circle is getting a price', 'MT-05: and isn''t chased yet');
-- e5 chooses to pay.
create temp table pay as select public.begin_membership_payment(pg_temp.sp(), pg_temp.u(5), 'mt05n-5@example.test') as j;
select is((select j ->> 'amount_kobo' from pay), '300000', 'MT-05: one of them pays, at the price she was told');
select is(public.apply_payment_success((select j ->> 'reference' from pay), jsonb_build_object('status', 'success', 'amount', 300000, 'currency', 'NGN', 'paid_at', '2027-03-20T11:00:00Z', 'channel', 'card', 'customer', jsonb_build_object('customer_code', 'CUS_synthetic', 'email', 'mt05n-5@example.test'))), 'applied', 'MT-05: it goes through');
select is((select status || ' to ' || (current_period_end at time zone 'UTC')::date from public.subscriptions where space_id = pg_temp.sp() and user_id = pg_temp.u(5)), 'active to 2027-04-30', 'MT-05: and she''s a paying member, a month from the end of the notice');
-- e6 chooses to leave.
select pg_temp.act_as(6);
select is((public.cancel_membership(pg_temp.sp(), 0)) ->> 'amount_kobo', '0', 'MT-05: another leaves, owing nothing');
select pg_temp.act_as(0);
select is(pg_temp.tick(6, '2027-03-20'), 'ticked', 'MT-05: with free access to the end of the notice');

-- New joiners pay, from the day it's set.
select pg_temp.joins(7);
select is(pg_temp.sub(7), 'past_due', 'MT-05: someone who joins now owes the price at once');
select is(pg_temp.tick(7, '2027-03-20'), 'ticking_blocked', 'MT-05: and can''t tick until it''s paid');
select is(pg_temp.told(7), 'Welcome to Mt05n Circle', 'MT-05: they''re told');
create temp table pay7 as select public.begin_membership_payment(pg_temp.sp(), pg_temp.u(7), 'mt05n-7@example.test') as j;
select is(public.apply_payment_success((select j ->> 'reference' from pay7), jsonb_build_object('status', 'success', 'amount', 300000, 'currency', 'NGN', 'paid_at', '2027-03-20T11:05:00Z', 'channel', 'card')), 'applied', 'MT-05: paid');
select is(pg_temp.tick(7, '2027-03-20'), 'ticked', 'MT-05: and they tick');
-- An admin who steps down was already here.
update public.memberships set role = 'member' where space_id = pg_temp.sp() and user_id = pg_temp.u(3);
select is(pg_temp.sub(3), 'trialing notice', 'MT-05: an admin who steps down gets notice too');

-- The end of it, for e4, who hasn't chosen.
select pg_temp.at('2027-03-29 11:00+00');
select lives_ok($$ select pg_temp.jobs(), pg_temp.jobs() $$, 'MT-05: 3 days before the end');
select is(pg_temp.told(4), 'Mt05n Circle has an administrative fee from Wednesday 31 March | Mt05n Circle is getting a price', 'MT-05: one reminder, however often the job runs');
select pg_temp.at('2027-03-31 21:30+00');
select pg_temp.jobs();
select is(pg_temp.tick(4, '2027-03-31'), 'ticked', 'MT-05: she ticks to the last evening');
select pg_temp.at('2027-03-31 22:30+00');
select pg_temp.jobs();
select is(pg_temp.sub(4), 'past_due notice', 'MT-05: then the fee is due, as for any member');
select ok(pg_temp.told(4) like '%Mt05n Circle isn’t free any more%', 'MT-05: and she''s told');
select is((select status from public.memberships where space_id = pg_temp.sp() and user_id = pg_temp.u(6)), 'left', 'MT-05: the one who left is out');
select is((select count(*)::int from public.claim_renewals(500) c join public.subscriptions s on s.id = c.subscription_id where s.user_id = pg_temp.u(4)), 0, 'MT-05: no card is ever charged for her');
select pg_temp.at('2027-04-05 22:30+00');
select pg_temp.jobs();
select is(pg_temp.sub(4), 'blocked notice', 'MT-05: unpaid after the usual 5 days, she''s blocked');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values ('05a00000-0000-4000-8000-0000000000b4', pg_temp.sp(), pg_temp.u(4), '2027-04-01', 'faith', 'Synthetic goal', 30, 'days');
-- SYNC-LATER: the 5th has locked by now, so ask on the 6th (the 5th's own late tick isn't refused for what's overdue any more).
select pg_temp.at('2027-04-06 07:00+00');
select is(pg_temp.tick(4, '2027-04-06'), 'ticking_blocked', 'MT-05: and can''t tick');
select is((select count(*)::int from public.payments where space_id = pg_temp.sp() and user_id = pg_temp.u(4)), 0, 'MT-05: still never charged');

-- With a free trial set, new people get it; someone back after leaving doesn't get a second start for nothing.
update public.space_settings set trial_days = 7 where space_id = pg_temp.sp();
select pg_temp.joins(8);
select is(pg_temp.sub(8), 'none', 'MT-05: with a trial, a new joiner isn''t asked yet: it starts with the first tick');
select pg_temp.joins(6);
select is(pg_temp.sub(6), 'past_due', 'MT-05: someone who left and came back pays');

-- A higher price later doesn't touch anyone; free again clears what was never paid.
update public.space_settings set membership_fee_kobo = 400000 where space_id = pg_temp.sp();
select is(pg_temp.sub(3) || ', ' || (select p.amount_kobo from public.subscriptions s join public.member_plans p on p.id = s.plan_id where s.space_id = pg_temp.sp() and s.user_id = pg_temp.u(3)), 'trialing notice, 300000', 'MT-05: a price change leaves the notice and its price alone');
update public.space_settings set membership_fee_kobo = 0 where space_id = pg_temp.sp();
select is(pg_temp.sub(4) || ', ' || pg_temp.sub(3) || ', ' || pg_temp.sub(5), 'ended notice, ended notice, active notice', 'MT-05: free again, nobody who never paid owes anything; the one who paid keeps her month');
select is((select takes_donations from public.spaces where id = pg_temp.sp()), false, 'MT-05: and it can''t ask for donations');
select pg_temp.joins(9);
select is(pg_temp.sub(9), 'none', 'MT-05: and new people join free');

-- WMT, which always had a price, is as it was.
select is((select priced_at from public.spaces where slug = 'wmt'), null, 'MT-05: WMT isn''t affected');
insert into public.memberships (space_id, user_id, role) select id, pg_temp.u(9), 'member' from public.spaces where slug = 'wmt';
select is((select count(*)::int from public.subscriptions s join public.spaces w on w.id = s.space_id where w.slug = 'wmt' and s.user_id = pg_temp.u(9)), 0, 'MT-05: joining it starts nothing, as before');
select is((select count(*)::int from information_schema.column_privileges where table_name = 'space_settings' and column_name = 'price_notice_days' and grantee = 'authenticated' and privilege_type = 'UPDATE'), 0, 'MT-05: an owner can''t shorten the notice');
select * from finish();
rollback;
