-- G-05: the coin shop. Own rows only (Spaces g05-a and g05-b); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(64);
-- The restore test runs this on a copy of a live group too, where the switch may be on. Only then is "made switched off" skipped: a fresh database still
-- checks it, because it has no people. Rolls back.
select set_config('wmt.live_on', (exists (select 1 from public.profiles) and enabled)::text, true) from public.platform_flags where key = 'coin_shop';

select set_config('wmt.test_now', '2027-04-10 09:00+00', true);
-- Space A: 1 owner, 2 admin, 3 to 7 members. Space B: 8 owner, 9 member.
insert into auth.users (id, email) select ('05000000-0000-4000-8000-0000000000e' || n)::uuid, 'g05-' || n || '@example.test' from generate_series(1, 9) n;
update public.profiles set first_name = 'Amina', time_zone = 'Africa/Lagos' where id::text like '05000000-%';
insert into public.spaces (id, slug, name) values ('05000000-0000-4000-8000-0000000000a1', 'g05-a', 'A'), ('05000000-0000-4000-8000-0000000000b1', 'g05-b', 'B');
insert into public.space_settings (space_id) values ('05000000-0000-4000-8000-0000000000a1'), ('05000000-0000-4000-8000-0000000000b1');
insert into public.memberships (space_id, user_id, role)
select (case when n < 8 then '05000000-0000-4000-8000-0000000000a1' else '05000000-0000-4000-8000-0000000000b1' end)::uuid, ('05000000-0000-4000-8000-0000000000e' || n)::uuid,
       (case when n in (1, 8) then 'owner' when n = 2 then 'admin' else 'member' end)::public.space_role from generate_series(1, 9) n;

create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('05000000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.act_as(n int, p_aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', p_aal)::text, true) $$;
create function pg_temp.give(n int, p_coins int) returns void language sql as $$
  insert into public.coin_ledger (space_id, user_id, amount, reason, key)
  select m.space_id, m.user_id, p_coins, 'Test coins', 'g05-test:' || gen_random_uuid() from public.memberships m where m.user_id = pg_temp.u(n) $$;
create function pg_temp.coins(n int) returns int language sql as $$ select coalesce((select coins from public.member_stats where user_id = pg_temp.u(n)), 0) $$;
create function pg_temp.stock(p_name text) returns int language sql as $$ select stock from public.shop_rewards where name = p_name $$;
create function pg_temp.reward(p_name text) returns uuid language sql as $$ select id from public.shop_rewards where name = p_name $$;
create function pg_temp.latest(n int) returns public.shop_redemptions language sql as $$
  select r from public.shop_redemptions r where user_id = pg_temp.u(n) order by requested_at desc, id desc limit 1 $$;
create function pg_temp.told(n int, p_title text) returns int language sql as $$
  select count(*)::int from public.notifications where user_id = pg_temp.u(n) and title = p_title $$;
-- In Space A: a tote (1,000, sizes), a mat (2,000, Green belt), a hidden tee and a digital wallpaper (100).
insert into public.shop_rewards (space_id, name, coins, min_rank, stock, options, physical, shown) values
  ('05000000-0000-4000-8000-0000000000a1', 'Sample tote', 1000, 0, 1, '{Small,Large}', true, true),
  ('05000000-0000-4000-8000-0000000000a1', 'Sample mat', 2000, 2, 5, '{}', true, true),
  ('05000000-0000-4000-8000-0000000000a1', 'Sample tee', 1500, 0, 5, '{}', true, false),
  ('05000000-0000-4000-8000-0000000000a1', 'Sample wallpaper', 100, 0, 5, '{}', false, true),
  ('05000000-0000-4000-8000-0000000000b1', 'B cap', 100, 0, 5, '{}', false, true);
select pg_temp.give(3, 2500), pg_temp.give(4, 999), pg_temp.give(5, 5000), pg_temp.give(2, 5000), pg_temp.give(9, 5000), pg_temp.give(6, 1000);

-- Off until the platform says so. ------------------------------------------------
select case when current_setting('wmt.live_on') = 'true' then skip('g05_coin_shop: coin_shop has been switched on since it was made', 1) else
  is((select enabled from public.platform_flags where key = 'coin_shop'), false, 'G-05: the shop is made switched off') end;
update public.platform_flags set enabled = false where key = 'coin_shop';
select pg_temp.act_as(3);
select is(public.coin_shop('05000000-0000-4000-8000-0000000000a1'), '{"open": false}'::jsonb, 'G-05: while it''s off, a member is told only that');
select throws_ok($$ select public.redeem_reward(pg_temp.reward('Sample wallpaper'), 100) $$, 'PT503', 'feature_paused', 'G-05: and can''t redeem');
select pg_temp.act_as(1);
select throws_ok($$ select public.save_shop_reward('05000000-0000-4000-8000-0000000000a1', null, 'Too early', '', 100, 0, 1, null, '{}', false, true) $$, 'PT503', 'feature_paused', 'G-05: its owner can''t add a reward');
select throws_ok($$ select public.set_feature_flag('05000000-0000-4000-8000-0000000000a1', 'coin_shop', true, 'Let me in') $$, '42501', 'platform_paused', 'G-05: nor can a Space''s owner open it alone');
update public.platform_flags set enabled = true where key = 'coin_shop';
update public.space_settings set module_shop = false where space_id = '05000000-0000-4000-8000-0000000000a1';
select pg_temp.act_as(3);
select is(public.coin_shop('05000000-0000-4000-8000-0000000000a1') ->> 'open', 'false', 'G-05: a Space can leave its own shop off');
update public.space_settings set module_shop = true where space_id = '05000000-0000-4000-8000-0000000000a1';
-- The other flags are still allowed, on both tables.
select lives_ok($$ select private.allow_feature_flag('g05_test_flag', 'Synthetic') $$, 'G-05: another flag can be added after this one');
select lives_ok($$ insert into public.feature_flags (space_id, key, enabled, reason) select '05000000-0000-4000-8000-0000000000a1', k, false, 'Synthetic' from unnest(array['move_me', 'file_uploads', 'payments_checkout', 'g05_test_flag']) k $$, 'G-05: and every earlier one is kept');
select throws_ok($$ insert into public.platform_flags (key, enabled, reason) values ('g05_unknown', true, 'Synthetic') $$, '23514', null, 'G-05: a name nobody allowed is still refused');

-- What she sees. -----------------------------------------------------------------
select is((select string_agg(r ->> 'name', ', ') from jsonb_array_elements(public.coin_shop('05000000-0000-4000-8000-0000000000a1') -> 'rewards') r),
  'Sample wallpaper, Sample tote, Sample mat', 'G-05: the rewards on show in her Space, cheapest first; not the hidden one');
select is((select (j ->> 'coins') || ' ' || (j ->> 'rank') || ' ' || (j ->> 'used_this_month') || ' ' || (j ->> 'overdue') || ' ' || (j ->> 'next_month') from public.coin_shop('05000000-0000-4000-8000-0000000000a1') j),
  '2500 0 false false 2027-05-01', 'G-05: with her coins, belt and whether this month is used');
select throws_ok($$ select public.coin_shop('05000000-0000-4000-8000-0000000000b1') $$, '42501', 'not_allowed', 'G-05: not another Space''s shop');

-- What stops her. ----------------------------------------------------------------
select throws_ok($$ select public.redeem_reward(pg_temp.reward('B cap'), 100) $$, 'P0002', 'not_found', 'G-05: not another Space''s reward');
select throws_ok($$ select public.redeem_reward(pg_temp.reward('Sample tee'), 1500, null, 'Office') $$, 'P0002', 'not_found', 'G-05: not a hidden one');
select throws_ok($$ select public.redeem_reward(pg_temp.reward('Sample tote'), 900, 'Small', 'Office') $$, '22023', 'price_changed', 'G-05: not at an old price');
select throws_ok($$ select public.redeem_reward(pg_temp.reward('Sample tote'), 1000, 'Huge', 'Office') $$, '22023', 'option_required', 'G-05: not a size it doesn''t come in');
select throws_ok($$ select public.redeem_reward(pg_temp.reward('Sample tote'), 1000, 'Small', ' ') $$, '22023', 'delivery_required', 'G-05: not without saying how to get it to her');
select throws_ok($$ select public.redeem_reward(pg_temp.reward('Sample mat'), 2000, null, 'Office') $$, '22023', 'belt_needed', 'G-05: not above her belt');
select pg_temp.act_as(4);
select throws_ok($$ select public.redeem_reward(pg_temp.reward('Sample tote'), 1000, 'Small', 'Office') $$, '22023', 'not_enough_coins', 'G-05: not one coin short');
select is(pg_temp.coins(4) || ' ' || pg_temp.stock('Sample tote'), '999 1', 'G-05: and nothing moves');
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds)
values ('05000000-0000-4000-8000-0000000000a1', pg_temp.u(6), pg_temp.u(6), '2027-04-08', 'reflection_note', '2027-04-09 08:00+00', 300);
select pg_temp.act_as(6);
select throws_ok($$ select public.redeem_reward(pg_temp.reward('Sample wallpaper'), 100) $$, '22023', 'something_overdue', 'G-05: not while something she owes is past its deadline');
select pg_temp.act_as(5, 'aal1');
insert into public.member_belts (space_id, user_id, belt, rank, xp_at) values ('05000000-0000-4000-8000-0000000000a1', pg_temp.u(5), 'green', 2, 4000) on conflict do nothing;
select lives_ok($$ select public.redeem_reward(pg_temp.reward('Sample mat'), 2000, null, 'Ikeja office') $$, 'G-05: with the belt, she can');

-- Asking. ------------------------------------------------------------------------
select pg_temp.act_as(3, 'aal1');
select lives_ok($$ select public.redeem_reward(pg_temp.reward('Sample tote'), 1000, ' Small ', ' 5 Sample Street ') $$, 'G-05: a member redeems');
select is(pg_temp.coins(3) || ' ' || pg_temp.stock('Sample tote'), '1500 0', 'G-05: the coins and the item are taken at once');
select is((select status || ' ' || option || ' ' || delivery || ' ' || coins || ' ' || month from pg_temp.latest(3)), 'requested Small 5 Sample Street 1000 2027-04-01', 'G-05: as she asked');
select is((select amount || ' ' || reason from public.coin_ledger where key = 'shop:' || (pg_temp.latest(3)).id), '-1000 Coin shop: Sample tote', 'G-05: with one row in her coin history');
select is(pg_temp.told(1, 'Amina asked for a reward') + pg_temp.told(2, 'Amina asked for a reward'), 4, 'G-05: the owner and the admin are told, about each');
select is(pg_temp.told(8, 'Amina asked for a reward'), 0, 'G-05: another Space''s owner isn''t');
select throws_ok($$ select public.redeem_reward(pg_temp.reward('Sample wallpaper'), 100) $$, '22023', 'one_a_month', 'G-05: one a month');
select is(public.coin_shop('05000000-0000-4000-8000-0000000000a1') ->> 'used_this_month', 'true', 'G-05: and the shop says so');
select pg_temp.act_as(2);
select throws_ok($$ select public.redeem_reward(pg_temp.reward('Sample tote'), 1000, 'Small', 'Office') $$, '22023', 'sold_out', 'G-05: the last one has gone');

-- Who can read and answer. ---------------------------------------------------------
set local role authenticated;
select pg_temp.act_as(4, 'aal1');
select is((select count(*)::int from public.shop_redemptions) + (select count(*)::int from public.shop_rewards), 0, 'G-05: a member can''t read anyone else''s request, or the list of rewards behind the shop');
select pg_temp.act_as(8);
select is((select count(*)::int from public.shop_redemptions), 0, 'G-05: nor can another Space''s owner');
select pg_temp.act_as(2, 'aal1');
select is((select count(*)::int from public.shop_redemptions), 0, 'G-05: nor an admin without the second step');
select throws_ok($$ update public.shop_redemptions set status = 'approved' $$, '42501', null, 'G-05: nobody writes to the table directly');
reset role;
select pg_temp.act_as(4, 'aal1');
select throws_ok($$ select public.decide_redemption((pg_temp.latest(3)).id, 'approve') $$, '42501', 'not_allowed', 'G-05: a member can''t approve');
select pg_temp.act_as(8);
select throws_ok($$ select public.decide_redemption((pg_temp.latest(3)).id, 'approve') $$, '42501', 'not_allowed', 'G-05: nor another Space''s owner');
select pg_temp.act_as(2);
select throws_ok($$ select public.decide_redemption((pg_temp.latest(3)).id, 'handed_over') $$, '22023', 'not_approved', 'G-05: not handed over before it''s approved');
select is(public.decide_redemption((pg_temp.latest(3)).id, 'approve', 'Ready on Friday'), 'approved', 'G-05: an admin approves');
select is(pg_temp.told(3, 'Your reward is approved'), 1, 'G-05: and she''s told');
select pg_temp.act_as(3, 'aal1');
select throws_ok($$ select public.cancel_redemption((pg_temp.latest(3)).id) $$, '22023', 'already_answered', 'G-05: too late to cancel');
select pg_temp.act_as(1);
select is(public.decide_redemption((pg_temp.latest(3)).id, 'handed_over'), 'handed_over', 'G-05: handed over');
select is((select delivery from pg_temp.latest(3)), null, 'G-05: which wipes her delivery note');
select throws_ok($$ select public.decide_redemption((pg_temp.latest(3)).id, 'decline', 'No') $$, '22023', 'already_answered', 'G-05: and it can''t be taken back after');

-- Declined: everything goes back. ----------------------------------------------------
select throws_ok($$ select public.decide_redemption((pg_temp.latest(5)).id, 'decline') $$, '22023', 'note_required', 'G-05: a decline needs a reason');
select is(public.decide_redemption((pg_temp.latest(5)).id, 'decline', 'We''re out of this colour'), 'declined', 'G-05: declined');
select is(pg_temp.coins(5) || ' ' || pg_temp.stock('Sample mat'), '5000 5', 'G-05: her coins and the item are back');
select is((select count(*) || ' ' || sum(amount) from public.coin_ledger where key like 'shop:' || (pg_temp.latest(5)).id || '%'), '2 0', 'G-05: as a second row, with the first one kept');
select is((select delivery from pg_temp.latest(5)), null, 'G-05: and her delivery note is wiped');
select is((select body from public.notifications where user_id = pg_temp.u(5) and title = 'Your reward wasn''t approved'), 'Your 2000 coins are back. We''re out of this colour', 'G-05: she''s told, with the reason');
select pg_temp.act_as(5, 'aal1');
select lives_ok($$ select public.redeem_reward(pg_temp.reward('Sample wallpaper'), 100) $$, 'G-05: a declined one doesn''t use up her month');
select lives_ok($$ select public.cancel_redemption((select id from public.shop_redemptions where user_id = pg_temp.u(5) and status = 'requested')) $$, 'G-05: she can cancel before it''s answered');
select is(pg_temp.coins(5) || ' ' || pg_temp.stock('Sample wallpaper'), '5000 5', 'G-05: and has everything back');
select pg_temp.act_as(4, 'aal1');
select throws_ok($$ select public.cancel_redemption((pg_temp.latest(5)).id) $$, 'P0002', 'not_found', 'G-05: nobody else can cancel for her');

-- Next month, by her own clock: 23:30 UTC on 30 April is 1 May in Lagos.
select set_config('wmt.test_now', '2027-04-30 22:30+00', true);
select pg_temp.act_as(3, 'aal1');
select throws_ok($$ select public.redeem_reward(pg_temp.reward('Sample wallpaper'), 100) $$, '22023', 'one_a_month', 'G-05: still April for her at 11:30pm');
select set_config('wmt.test_now', '2027-04-30 23:30+00', true);
select lives_ok($$ select public.redeem_reward(pg_temp.reward('Sample wallpaper'), 100) $$, 'G-05: May at half past midnight, and she can redeem again');

-- The admin's own request, and the rewards form. ---------------------------------------
select pg_temp.act_as(2);
select lives_ok($$ select public.redeem_reward(pg_temp.reward('Sample wallpaper'), 100) $$, 'G-05: an admin redeems like anyone');
select throws_ok($$ select public.decide_redemption((pg_temp.latest(2)).id, 'approve') $$, '42501', 'your_own', 'G-05: but can''t answer their own');
select public.save_shop_reward('05000000-0000-4000-8000-0000000000a1', null, ' Sample bottle ', '', 1200, 1, 3, null, '{Blue, Ivory,Blue,""}', true, false);
select is((select array_to_string(options, ',') || ' ' || shown from public.shop_rewards where name = 'Sample bottle'), 'Blue,Ivory false', 'G-05: an admin adds a reward, each option once');
select throws_ok($$ select public.save_shop_reward('05000000-0000-4000-8000-0000000000a1', pg_temp.reward('Sample wallpaper'), 'Sample wallpaper', '', 100, 0, 9, 5, '{}', false, true) $$, '22023', 'stock_changed', 'G-05: a stale form can''t put back stock that has gone');
select throws_ok($$ select public.save_shop_reward('05000000-0000-4000-8000-0000000000b1', null, 'Not mine', '', 100, 0, 1, null, '{}', false, true) $$, '42501', 'not_allowed', 'G-05: nor add to another Space');
select pg_temp.act_as(3, 'aal1');
select throws_ok($$ select public.save_shop_reward('05000000-0000-4000-8000-0000000000a1', null, 'Free', '', 1, 0, 1, null, '{}', false, true) $$, '42501', 'not_allowed', 'G-05: a member can''t add one');
select is(jsonb_array_length(public.export_my_data() -> 'shop_redemptions'), 2, 'G-05: her requests are in Download my data');

-- Closed again: no new requests, and the ones already paid for can still be answered.
update public.platform_flags set enabled = false where key = 'coin_shop';
select pg_temp.act_as(1);
select is(public.decide_redemption((pg_temp.latest(3)).id, 'approve'), 'approved', 'G-05: closing the shop leaves nobody waiting');
select * from finish();
rollback;
