-- MT-02: the owner's settings page. Own rows only (mt02-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(48);
-- The restore test runs this on a copy of a live group too, where the switch may be on. Only then is "made switched off" skipped: a fresh database still
-- checks it, because it has no people. Rolls back.
select set_config('wmt.live_on', (exists (select 1 from public.profiles) and enabled)::text, true) from public.platform_flags where key = 'owner_settings';

insert into auth.users (id, email) select ('02000000-0000-4000-8000-0000000000e' || n)::uuid, 'mt02-' || n || '@example.test' from generate_series(1, 4) n;
insert into public.spaces (id, slug, name, charging) values
  ('02000000-0000-4000-8000-0000000000a1', 'mt02-one', 'Mt02 One', 'off'), ('02000000-0000-4000-8000-0000000000a2', 'mt02-two', 'Mt02 Two', 'allowed');
insert into public.space_settings (space_id) values ('02000000-0000-4000-8000-0000000000a1'), ('02000000-0000-4000-8000-0000000000a2');
insert into public.memberships (space_id, user_id, role) values
  ('02000000-0000-4000-8000-0000000000a1', '02000000-0000-4000-8000-0000000000e1', 'owner'), ('02000000-0000-4000-8000-0000000000a1', '02000000-0000-4000-8000-0000000000e2', 'admin'),
  ('02000000-0000-4000-8000-0000000000a1', '02000000-0000-4000-8000-0000000000e3', 'member'), ('02000000-0000-4000-8000-0000000000a2', '02000000-0000-4000-8000-0000000000e4', 'owner');
update public.profiles set first_name = 'Amina', time_zone = 'Africa/Lagos' where id = '02000000-0000-4000-8000-0000000000e1';
update public.profiles set time_zone = 'America/New_York' where id = '02000000-0000-4000-8000-0000000000e3';
create function pg_temp.act_as(n int, p_aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', '02000000-0000-4000-8000-0000000000e' || n, 'role', 'authenticated', 'aal', p_aal)::text, true) $$;
create function pg_temp.sp(n int) returns uuid language sql as $$ select ('02000000-0000-4000-8000-0000000000a' || n)::uuid $$;
create function pg_temp.save(p jsonb, n int default 1) returns jsonb language sql as $$ select public.save_owner_settings(pg_temp.sp(n), p) $$;
-- Noon in Lagos on a quiet day: nobody's closing time is near.
select set_config('wmt.test_now', '2027-03-10 11:00:00+00', true);
update public.spaces set takes_donations = false where id = pg_temp.sp(1);   -- as create_space makes it

-- Off, and owner only.
select case when current_setting('wmt.live_on') = 'true' then skip('mt02_owner_settings: owner_settings has been switched on since it was made', 1) else
  is((select enabled from public.platform_flags where key = 'owner_settings'), false, 'MT-02: it''s made switched off') end;
update public.platform_flags set enabled = false where key = 'owner_settings';
select pg_temp.act_as(1);
select throws_ok($$ select public.owner_settings(pg_temp.sp(1)) $$, 'PT503', 'feature_paused', 'MT-02: and while it is, the owner can''t open it');
select throws_ok($$ select pg_temp.save('{"daily_standard_pct": 70}') $$, 'PT503', 'feature_paused', 'MT-02: or save');
update public.platform_flags set enabled = true where key = 'owner_settings';
select lives_ok($$ select public.owner_settings(pg_temp.sp(1)) $$, 'MT-02: on, she can');
select pg_temp.act_as(1, 'aal1');
select throws_ok($$ select public.owner_settings(pg_temp.sp(1)) $$, '42501', 'not_allowed', 'MT-02: but not before her second sign-in step');
select pg_temp.act_as(2);
select throws_ok($$ select public.owner_settings(pg_temp.sp(1)) $$, '42501', 'not_allowed', 'MT-02: not an admin');
select throws_ok($$ select pg_temp.save('{"daily_standard_pct": 70}') $$, '42501', 'not_allowed', 'MT-02: to change either');
select pg_temp.act_as(3);
select throws_ok($$ select public.make_space_invite(pg_temp.sp(1), 5, 7) $$, '42501', 'not_allowed', 'MT-02: not a member');
select pg_temp.act_as(4);
select throws_ok($$ select pg_temp.save('{"name": "Mt02 Taken over"}') $$, '42501', 'not_allowed', 'MT-02: not another Space''s owner');
select set_config('request.jwt.claims', '{}', true);
select throws_ok($$ select public.owner_settings(pg_temp.sp(1)) $$, '42501', 'not_allowed', 'MT-02: not someone signed out');

-- The rules.
select pg_temp.act_as(1);
select is((public.owner_settings(pg_temp.sp(1)) -> 'settings') - array['trial_days', 'membership_fee_kobo', 'slept_off', 'miss_notes_whatsapp', 'module_quran', 'module_courses', 'module_money',
                 'default_time_zone', 'use_member_time_zone', 'quiet_start', 'quiet_end', 'salah_built_in', 'module_community', 'module_seasons', 'module_shop', 'module_certificates'],
  '{"daily_standard_pct": 80, "lock_time": "23:00", "miss_reflection_note": true, "miss_buddy_note": true, "miss_pledge_kobo": null, "leave_credits_per_month": 1}'::jsonb, 'MT-02: it opens with what''s set');
select is(pg_temp.save('{"daily_standard_pct": 70, "miss_buddy_note": false, "leave_credits_per_month": 2, "module_money": false}') -> 'settings' ->> 'daily_standard_pct', '70', 'MT-02: she changes some rules, and gets them back');
select is((select daily_standard_pct || ' ' || coalesce(miss_pledge_kobo, 0) || ' ' || miss_buddy_note || ' ' || leave_credits_per_month || ' ' || leave_credits_max || ' ' || module_money || ' ' || miss_reflection_note || ' ' || lock_time
            from public.space_settings where space_id = pg_temp.sp(1)), '70 0 false 2 4 false true 23:00:00', 'MT-02: those are saved, and only those');
select throws_ok($$ select pg_temp.save('{"miss_pledge_kobo": 500000}') $$, 'P0001', 'donations_off', 'MT-02: a free Space can''t ask for donations');
select is((select count(*)::int from public.space_settings where space_id = pg_temp.sp(2) and daily_standard_pct = 80 and miss_buddy_note), 1, 'MT-02: the other Space is as it was');
select throws_ok($$ select pg_temp.save('{"daily_standard_pct": 20}') $$, '22023', 'bad_change', 'MT-02: not below the lowest standard');
select throws_ok($$ select pg_temp.save('{"daily_standard_pct": "lots"}') $$, '22023', 'bad_change', 'MT-02: not a word for a number');
select throws_ok($$ select pg_temp.save('{"miss_buddy_note": null}') $$, '22023', 'bad_change', 'MT-02: not nothing where there has to be an answer');
select throws_ok($$ select pg_temp.save('{"open_seasons": ["x"]}') $$, '22023', 'bad_change', 'MT-02: not a setting that isn''t on the page');
select throws_ok($$ select pg_temp.save('{"space_id": "02000000-0000-4000-8000-0000000000a2", "daily_standard_pct": 60}') $$, '22023', 'bad_change', 'MT-02: not another Space''s row');
select throws_ok($$ select pg_temp.save('{}') $$, '22023', 'bad_change', 'MT-02: not an empty save');
select throws_ok($$ select pg_temp.save('{"daily_standard_pct": 90, "name": "x"}') $$, '22023', 'bad_name', 'MT-02: one bad answer');
select is((select daily_standard_pct::int from public.space_settings where space_id = pg_temp.sp(1)), 70, 'MT-02: and none of it is saved');

-- The closing time. Lagos closes at 11pm; New York's 11pm is 5 hours later (daylight saving hasn't started on 10 March).
select lives_ok($$ select pg_temp.save('{"lock_time": "22:00"}') $$, 'MT-02: at noon the closing time can move');
select set_config('wmt.test_now', '2027-03-10 20:30:00+00', true);   -- 9:30pm in Lagos
select throws_ok($$ select pg_temp.save('{"lock_time": "21:00"}') $$, '22023', 'closing_now', 'MT-02: at 9:30pm it can''t move to 9pm: today would close at once');
select lives_ok($$ select pg_temp.save('{"lock_time": "23:00"}') $$, 'MT-02: but it can move later');
select set_config('wmt.test_now', '2027-03-10 22:30:00+00', true);   -- 11:30pm in Lagos
select throws_ok($$ select pg_temp.save('{"lock_time": "00:00"}') $$, '22023', 'closing_now', 'MT-02: at 11:30pm it can''t move to midnight: a closed day would open again');
select set_config('wmt.test_now', '2027-03-11 03:30:00+00', true);   -- 10:30pm in New York, 4:30am in Lagos
select throws_ok($$ select pg_temp.save('{"lock_time": "22:00"}') $$, '22023', 'closing_now', 'MT-02: it looks at every member''s own evening, not only the owner''s');
select is((select lock_time::text from public.space_settings where space_id = pg_temp.sp(1)), '23:00:00', 'MT-02: refused, it stays as it was');
select set_config('wmt.test_now', '2027-03-10 11:00:00+00', true);

-- The name.
select is(pg_temp.save('{"name": "  Mt02   Renamed "}') ->> 'name', 'Mt02 Renamed', 'MT-02: she renames it');
select is((select slug from public.spaces where id = pg_temp.sp(1)), 'mt02-one', 'MT-02: its address stays, so links still work');
select throws_ok($$ select pg_temp.save('{"name": "We Move Tomorrow Abuja"}') $$, '22023', 'name_taken', 'MT-02: not to pass for WMT');

-- The price: asked for where the Space can't charge, set where it can.
select is(pg_temp.save('{"membership_fee_kobo": 300000, "trial_days": 7}') ->> 'charging', 'waiting', 'MT-02: a Space that can''t charge yet asks for its price');
select is((select membership_fee_kobo || ' ' || (select count(*) from public.member_plans where space_id = pg_temp.sp(1)) from public.space_settings where space_id = pg_temp.sp(1)), '0 0', 'MT-02: and nobody pays');
select is((select asked_fee_kobo || ' ' || asked_trial_days from public.spaces where id = pg_temp.sp(1)), '300000 7', 'MT-02: it''s kept as asked');
select is(pg_temp.save('{"membership_fee_kobo": 0}') ->> 'charging', 'off', 'MT-02: asking can be taken back');
select throws_ok($$ select pg_temp.save('{"membership_fee_kobo": 50}') $$, '22023', 'bad_price', 'MT-02: not 50 kobo');
select pg_temp.act_as(4);
select lives_ok($$ select pg_temp.save('{"membership_fee_kobo": 500000, "trial_days": 10}', 2) $$, 'MT-02: a Space that can charge sets its price');
insert into public.subscriptions (space_id, user_id, plan_id, status) select space_id, '02000000-0000-4000-8000-0000000000e4', id, 'active' from public.member_plans where space_id = pg_temp.sp(2);
select lives_ok($$ select pg_temp.save('{"membership_fee_kobo": 700000}', 2) $$, 'MT-02: and changes it');
select is(pg_temp.save('{"miss_pledge_kobo": 500000}', 2) -> 'settings' ->> 'miss_pledge_kobo', '500000', 'MT-02: with a price, it can ask for a donation');
select is(pg_temp.save('{"miss_pledge_kobo": null}', 2) -> 'settings' -> 'miss_pledge_kobo', 'null'::jsonb, 'MT-02: and stop');
select is((select p.amount_kobo || ' ' || (select amount_kobo || ' ' || trial_days from public.member_plans where space_id = pg_temp.sp(2) and active)
             from public.subscriptions s join public.member_plans p on p.id = s.plan_id where s.space_id = pg_temp.sp(2)), '500000 700000 10', 'MT-02: members keep the price they started on; new ones pay the new one');

-- Invite links, and the record.
select pg_temp.act_as(1);
select is(jsonb_array_length(public.make_space_invite(pg_temp.sp(1), 25, 14) -> 'invites'), 1, 'MT-02: she makes a link');
select is((select role || ' ' || max_uses || ' ' || (expires_at::date - now()::date) from public.invites where space_id = pg_temp.sp(1)), 'member 25 14', 'MT-02: for members, for that many, for that long');
select throws_ok($$ select public.make_space_invite(pg_temp.sp(1), 0, 14) $$, '22023', 'bad_invite', 'MT-02: not a link for nobody');
select is(public.stop_space_invite(pg_temp.sp(1), (select id from public.invites where space_id = pg_temp.sp(1))) -> 'invites', '[]'::jsonb, 'MT-02: she stops it, and it''s gone from the page');
select is((select (public.owner_settings(pg_temp.sp(1)) #>> '{changes,0,by}') || ' ' || string_agg(x ->> 'action', ',' order by x ->> 'action' collate "C") from (select distinct on (x ->> 'action') x from jsonb_array_elements(public.owner_settings(pg_temp.sp(1)) -> 'changes') x) y),
  'Amina invite.made,invite.stopped,space.updated,space_settings.update', 'MT-02: every kind of change is on record, with who');
select is((select count(*)::int from jsonb_array_elements(public.owner_settings(pg_temp.sp(1)) -> 'changes') x where x -> 'changed' -> 'daily_standard_pct' = '{"from": 80, "to": 70}'), 1, 'MT-02: with what it was and what it became');
select * from finish();
rollback;
